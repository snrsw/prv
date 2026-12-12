import { posix } from "node:path";
import type { DiffMode } from "../diff/types";
import type { FileSide } from "../file/loader";
import type { SymbolHit, SymbolResult } from "../shared/symbols";

/** Identifiers we search for; anything else is refused (and can't reach git as an option). */
export const SYMBOL_NAME = /^[A-Za-z_$][\w$]*$/;

/** Hits past this are dropped and the result is marked truncated. */
const MAX_HITS = 500;
/** A hit's line text is cut to this many characters (minified files have huge lines). */
const MAX_TEXT = 240;
/** Repeat lookups within this window reuse the last answer. */
const CACHE_TTL_MS = 10_000;
const CACHE_MAX = 64;

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

type Lang = "js" | "python" | "go" | "other";

function langOf(path: string): Lang {
  const ext = posix.extname(path).toLowerCase();
  if (/^\.(?:[mc]?[jt]sx?|vue|svelte)$/.test(ext)) return "js";
  if (ext === ".py" || ext === ".pyi") return "python";
  if (ext === ".go") return "go";
  return "other";
}

/**
 * Line patterns that declare `name`, by language. Search-based, like GitHub's
 * code navigation for most languages: a declaring keyword before the name, or
 * a method / assigned function shape. Fast and dependency-free; no type info.
 */
export function definitionMatcher(name: string): (path: string, text: string) => boolean {
  const n = escapeRe(name);
  const keyword = new RegExp(
    String.raw`(?:^|[^\w$.])(?:function\*?|class|interface|type|enum|namespace|module|struct|trait|record|object|fn|fun|func|def|sub|impl|macro_rules!|protocol|typealias|union)\s+${n}(?![\w$])`,
  );
  const jsVar = new RegExp(String.raw`(?:^|[^\w$.])(?:const|let|var)\s+${n}(?![\w$])`);
  // `name(a, b) {` / `async name<T>(…): R {` — a method; `name: function` / `name = (…) =>`.
  const jsMethod = new RegExp(
    String.raw`^\s*(?:(?:export|default|async|static|public|private|protected|readonly|override|abstract|get|set)\s+|\*\s*)*${n}\s*(?:<[^>]*>)?\s*\([^)]*\)\s*(?::\s*[^={;]+)?\{`,
  );
  const jsAssignedFn = new RegExp(
    String.raw`(?:^|[^\w$])${n}\s*[:=]\s*(?:async\s+)?(?:function\b|(?:<[^>]*>)?\([^)]*\)\s*(?::\s*[^=]+)?=>|[\w$]+\s*=>)`,
  );
  const pyAssign = new RegExp(String.raw`^${n}\s*(?::[^=]*)?=(?!=)`);
  const goDecl = new RegExp(
    String.raw`^(?:func\s+(?:\([^)]*\)\s*)?${n}\b|\s*(?:var|const|type)\s+${n}\b|\s+${n}\s+(?:struct|interface)\b|\s+${n}(?:\s*,\s*\w+)*\s+(?:[\w.*\[\]]+\s*)?=[^=])`,
  );
  // Shared by C-like languages: `Type name(args) {` at the start of a line.
  const cLikeFn = new RegExp(
    String.raw`^\s*(?:[\w$<>,\[\]*&:]+\s+)+\*?${n}\s*\([^;]*\)\s*(?:const\s*)?(?:throws [\w., ]+)?\{?\s*$`,
  );
  const callKeywords = /^\s*(?:return|else|new|await|throw|yield|case|typeof|delete|void)\b/;
  return (path, text) => {
    if (keyword.test(text)) return true;
    switch (langOf(path)) {
      case "js":
        return jsVar.test(text) || jsMethod.test(text) || jsAssignedFn.test(text);
      case "python":
        return pyAssign.test(text);
      case "go":
        return goDecl.test(text);
      default:
        return cLikeFn.test(text) && !callKeywords.test(text);
    }
  };
}

type Target = { cwd: string; args: string[]; prefix: string };

/** Where (and with which `git grep` arguments) to search the given side of `mode`. */
function grepTarget(mode: DiffMode, side: FileSide): Target | null {
  if (mode.kind === "files") {
    // Not necessarily a repository: search the shown paths as plain files.
    return side === "new"
      ? { cwd: mode.cwd, args: ["--no-index", "--", ...mode.paths], prefix: "" }
      : null;
  }
  const ref = side === "old" ? mode.leftRef : mode.right.kind === "ref" ? mode.right.ref : null;
  if (ref === null) return { cwd: mode.cwd, args: ["--untracked", "--"], prefix: "" };
  return { cwd: mode.cwd, args: [ref, "--"], prefix: `${ref}:` };
}

/** Parse `git grep -n -z` output: `path\0line\0text` per line. */
export function parseGrep(
  out: string,
  prefix: string,
  limit = MAX_HITS,
): {
  hits: SymbolHit[];
  truncated: boolean;
} {
  const hits: SymbolHit[] = [];
  let start = 0;
  while (start < out.length) {
    let end = out.indexOf("\n", start);
    if (end === -1) end = out.length;
    const a = out.indexOf("\0", start);
    const b = a === -1 ? -1 : out.indexOf("\0", a + 1);
    if (a !== -1 && b !== -1 && b < end) {
      if (hits.length >= limit) return { hits, truncated: true };
      let path = out.slice(start, a);
      if (prefix && path.startsWith(prefix)) path = path.slice(prefix.length);
      const text = out.slice(b + 1, end);
      hits.push({
        path,
        line: Number(out.slice(a + 1, b)),
        text: text.length > MAX_TEXT ? text.slice(0, MAX_TEXT) : text,
      });
    }
    start = end + 1;
  }
  return { hits, truncated: false };
}

/** Split hits into definitions and references. */
export function classify(name: string, hits: SymbolHit[]): Omit<SymbolResult, "truncated"> {
  const isDef = definitionMatcher(name);
  const definitions: SymbolHit[] = [];
  const references: SymbolHit[] = [];
  for (const h of hits) (isDef(h.path, h.text) ? definitions : references).push(h);
  return { definitions, references };
}

const cache = new Map<string, { at: number; result: Promise<SymbolResult> }>();

/**
 * Definitions and references of `name` on one side of `mode`, by a whole-word
 * `git grep` (tracked files, plus untracked ones for the working tree). git
 * grep reads refs straight from the object store, so no checkout is needed.
 */
export function findSymbol(mode: DiffMode, name: string, side: FileSide): Promise<SymbolResult> {
  if (!SYMBOL_NAME.test(name)) return Promise.reject(new Error("invalid symbol name"));
  const key = JSON.stringify([mode, side, name]);
  const now = Date.now();
  const hit = cache.get(key);
  if (hit && now - hit.at < CACHE_TTL_MS) return hit.result;
  const result = search(mode, name, side);
  cache.set(key, { at: now, result });
  result.catch(() => cache.delete(key));
  if (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value!);
  return result;
}

async function search(mode: DiffMode, name: string, side: FileSide): Promise<SymbolResult> {
  const target = grepTarget(mode, side);
  if (!target) return { definitions: [], references: [], truncated: false };
  const proc = Bun.spawn(
    [
      "git",
      "-C",
      target.cwd,
      "grep",
      "-n",
      "-z",
      "-I",
      "-w",
      "-F",
      "--no-color",
      "-e",
      name,
      ...target.args,
    ],
    { stdout: "pipe", stderr: "pipe" },
  );
  // Stop reading (and kill git) once enough lines are in: a common name in a
  // big repository shouldn't make the reader wait for every match.
  const decoder = new TextDecoder();
  let out = "";
  let lines = 0;
  const reader = proc.stdout.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    const text = decoder.decode(value, { stream: true });
    out += text;
    for (let i = text.indexOf("\n"); i !== -1; i = text.indexOf("\n", i + 1)) lines++;
    if (lines > MAX_HITS) {
      proc.kill();
      void reader.cancel();
      break;
    }
  }
  const code = await proc.exited;
  // 1 means "no match"; a kill after enough lines is fine too.
  if (code !== 0 && code !== 1 && lines <= MAX_HITS) {
    const err = (await new Response(proc.stderr).text()).trim();
    throw new Error(err || `git grep exited with ${code}`);
  }
  const { hits, truncated } = parseGrep(out, target.prefix);
  return { ...classify(name, hits), truncated };
}
