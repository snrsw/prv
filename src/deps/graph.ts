import { posix } from "node:path";
import { loadFile } from "../file/loader";
import type { DiffMode, FileDiff } from "../diff/types";

/** For each changed file, the other changed files it imports. Files without such imports are absent. */
export type DepEdges = Record<string, string[]>;

const JS_EXTS = [".ts", ".tsx", ".mts", ".cts", ".js", ".jsx", ".mjs", ".cjs"];
const RESOLVE_EXTS = [...JS_EXTS, ".json", ".css", ".scss", ".html"];

type Lang = "js" | "css" | "python" | "go";

function langOf(path: string): Lang | null {
  const ext = posix.extname(path).toLowerCase();
  if (JS_EXTS.includes(ext) || ext === ".vue" || ext === ".svelte" || ext === ".html") return "js";
  if (ext === ".css" || ext === ".scss" || ext === ".less") return "css";
  if (ext === ".py") return "python";
  if (ext === ".go") return "go";
  return null;
}

/** Module specifiers a file imports, as written. */
export function extractSpecifiers(path: string, content: string): string[] {
  const lang = langOf(path);
  if (lang === null) return [];
  const out: string[] = [];
  const collect = (re: RegExp) => {
    for (const m of content.matchAll(re)) out.push(m[1]!);
  };
  switch (lang) {
    case "js":
      // import x from "a"; export * from "a"; import "a"
      collect(/\b(?:import|export)\b[^'"`;]*?\bfrom\s*['"]([^'"]+)['"]/g);
      collect(/\bimport\s*['"]([^'"]+)['"]/g);
      // require("a"), import("a")
      collect(/\b(?:require|import)\s*\(\s*['"]([^'"]+)['"]\s*\)/g);
      // <script src="./a.ts">, <link href="./a.css">
      if (path.endsWith(".html")) collect(/\b(?:src|href)\s*=\s*['"](\.[^'"]+)['"]/g);
      break;
    case "css":
      collect(/@(?:import|use|forward)\s+(?:url\()?\s*['"]([^'"]+)['"]/g);
      break;
    case "python":
      collect(/^\s*from\s+([.\w]+)\s+import\b/gm);
      for (const m of content.matchAll(/^\s*import\s+([\w., ]+)/gm)) {
        for (const part of m[1]!.split(",")) {
          const name = part.trim().split(/\s+/)[0];
          if (name) out.push(name);
        }
      }
      break;
    case "go":
      collect(/^\s*import\s+(?:\w+\s+)?"([^"]+)"/gm);
      for (const block of content.matchAll(/^\s*import\s*\(([\s\S]*?)\)/gm)) {
        for (const m of block[1]!.matchAll(/"([^"]+)"/g)) out.push(m[1]!);
      }
      break;
  }
  return out;
}

/**
 * The changed files a specifier written in `from` refers to. Only relative
 * paths resolve for JS and CSS (CSS treats a bare name as relative too); Python and Go modules match changed files
 * by path suffix, since the package root is not known.
 */
export function resolveSpecifier(from: string, spec: string, known: Set<string>): string[] {
  const lang = langOf(from);
  const dir = posix.dirname(from);
  if (lang === "js" || lang === "css") {
    // CSS resolves a bare `@import "a.css"` against the file's own directory.
    const relative = spec.startsWith(".") || (lang === "css" && !/^(~|[a-z]+:|\/)/i.test(spec));
    if (!relative) return [];
    const clean = spec.split(/[?#]/)[0]!;
    const base = posix.normalize(posix.join(dir, clean));
    const hit = firstKnown(jsCandidates(base), known);
    return hit ? [hit] : [];
  }
  if (lang === "python") return resolvePython(dir, spec, known);
  if (lang === "go") return resolveGo(spec, known);
  return [];
}

function jsCandidates(base: string): string[] {
  const out = [base];
  // TypeScript ESM writes `./a.js` for `./a.ts`.
  const ext = posix.extname(base);
  const stem = JS_EXTS.includes(ext) ? base.slice(0, -ext.length) : null;
  for (const e of RESOLVE_EXTS) {
    if (stem !== null) out.push(stem + e);
    out.push(base + e);
  }
  for (const e of RESOLVE_EXTS) out.push(`${base}/index${e}`);
  // CSS partials: `@use "a"` loads `_a.scss`.
  out.push(posix.join(posix.dirname(base), `_${posix.basename(base)}.scss`));
  return out;
}

function firstKnown(candidates: string[], known: Set<string>): string | null {
  return candidates.find((c) => known.has(c)) ?? null;
}

function resolvePython(dir: string, spec: string, known: Set<string>): string[] {
  const dots = spec.match(/^\.*/)![0].length;
  const modPath = spec.slice(dots).split(".").filter(Boolean).join("/");
  const forms = (p: string) => [`${p}.py`, `${p}/__init__.py`];
  if (dots > 0) {
    let base = dir;
    for (let i = 1; i < dots; i++) base = posix.dirname(base);
    const target = modPath ? posix.join(base, modPath) : posix.join(base, "__init__");
    const hit = firstKnown(modPath ? forms(target) : [`${target}.py`], known);
    return hit ? [hit] : [];
  }
  if (!modPath) return [];
  const suffixes = forms(modPath);
  const hits = [...known].filter((k) => suffixes.some((s) => k === s || k.endsWith("/" + s)));
  return hits.length === 1 ? hits : [];
}

function resolveGo(spec: string, known: Set<string>): string[] {
  // A Go import names a package directory; it depends on every non-test file there.
  return [...known].filter((k) => {
    if (!k.endsWith(".go") || k.endsWith("_test.go")) return false;
    const d = posix.dirname(k);
    return d !== "." && (spec === d || spec.endsWith("/" + d));
  });
}

/** Import edges among `files`, read from the new side (the old side for deleted files). */
export async function computeDeps(mode: DiffMode, files: FileDiff[]): Promise<DepEdges> {
  const known = new Set(files.map((f) => f.path));
  const edges: DepEdges = {};
  await Promise.all(
    files.map(async (f) => {
      if (f.binary || langOf(f.path) === null) return;
      const side = f.status === "deleted" ? "old" : "new";
      const content = await loadFile(
        mode,
        f.status === "deleted" ? (f.oldPath ?? f.path) : f.path,
        side,
      );
      if (content.kind !== "text") return;
      const targets = new Set<string>();
      for (const spec of extractSpecifiers(f.path, content.content)) {
        for (const t of resolveSpecifier(f.path, spec, known)) {
          if (t !== f.path) targets.add(t);
        }
      }
      if (targets.size > 0) edges[f.path] = [...targets].sort();
    }),
  );
  return edges;
}
