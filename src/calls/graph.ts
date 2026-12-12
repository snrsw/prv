import { posix } from "node:path";
import { extractSpecifiers, resolveSpecifier } from "../deps/graph";
import type { DiffMode, FileDiff } from "../diff/types";
import { loadFile } from "../file/loader";
import type { CallGraph, FnNode } from "../shared/calls";

/** A function or method found in a file: where it starts and ends (1-based, inclusive). */
export type FnDecl = { name: string; line: number; end: number };

type Lang = "js" | "python" | "go" | "rust" | "other";

function langOf(path: string): Lang | null {
  const ext = posix.extname(path).toLowerCase();
  if (/^\.(?:[mc]?[jt]sx?|vue|svelte)$/.test(ext)) return "js";
  if (ext === ".py") return "python";
  if (ext === ".go") return "go";
  if (ext === ".rs") return "rust";
  if (/^\.(?:java|kt|kts|swift|cs|c|h|cc|cpp|hpp|scala|php|dart)$/.test(ext)) return "other";
  return null;
}

const ID = String.raw`[A-Za-z_$][\w$]*`;
/** Words a method-shaped line can start with that are not a method name. */
const NOT_NAMES = new Set([
  "if",
  "for",
  "while",
  "switch",
  "catch",
  "return",
  "function",
  "else",
  "do",
  "try",
  "with",
  "new",
  "typeof",
  "await",
  "yield",
  "throw",
  "case",
  "super",
  "this",
  "sizeof",
]);

const DECLS: Record<Lang, RegExp[]> = {
  js: [
    new RegExp(String.raw`^\s*(?:export\s+)?(?:default\s+)?(?:async\s+)?function\s*\*?\s*(${ID})`),
    // const f = (…) => / function / x => / useCallback( / memo( / forwardRef(
    new RegExp(
      String.raw`^\s*(?:export\s+)?(?:const|let|var)\s+(${ID})\s*(?::[^=]+)?=\s*(?:async\s+)?(?:function\b|(?:<[^>]*>)?\([^)]*\)?\s*(?::[^=]+)?=>|${ID}\s*=>|\($|(?:React\.)?(?:useCallback|memo|forwardRef)\s*\()`,
    ),
    // A method: `name(a) {`, `async name<T>(a): R {`
    new RegExp(
      String.raw`^\s*(?:(?:public|private|protected|static|async|override|readonly|abstract|get|set)\s+)*\*?(${ID})\s*(?:<[^>]*>)?\s*\([^)]*\)\s*(?::\s*[^={;]+)?\{\s*$`,
    ),
  ],
  python: [/^\s*(?:async\s+)?def\s+(\w+)/],
  go: [/^func\s+(?:\([^)]*\)\s*)?(\w+)/],
  rust: [
    /^\s*(?:pub(?:\([^)]*\))?\s+)?(?:const\s+)?(?:async\s+)?(?:unsafe\s+)?(?:extern\s+"[^"]*"\s+)?fn\s+(\w+)/,
  ],
  other: [
    /\b(?:fun|func|def)\s+(\w+)/,
    /^\s*(?:[\w<>[\],?*&:]+\s+)+\*?(\w+)\s*\([^;]*\)\s*(?:const\s*)?(?:throws\s+[\w., ]+)?\{?\s*$/,
  ],
};

const MAX_BODY = 3000;

/** The last line of a brace-delimited declaration starting at `start` (0-based index). */
function braceEnd(lines: string[], start: number): number {
  let depth = 0;
  let opened = false;
  const last = Math.min(lines.length - 1, start + MAX_BODY);
  for (let i = start; i <= last; i++) {
    // Strings and comments are blanked; brackets in a regex literal can still skew the count.
    const text = codeOnly(lines[i]!);
    for (const ch of text) {
      if (ch === "{" || ch === "(" || ch === "[") {
        depth++;
        opened = true;
      } else if (ch === "}" || ch === ")" || ch === "]") depth--;
    }
    if (depth <= 0 && (opened || /[;,]\s*$|=>.*\S/.test(text))) return i;
  }
  return last;
}

const indentOf = (s: string) => s.length - s.trimStart().length;

/** The last line of an indentation-delimited (Python) block starting at `start`. */
function indentEnd(lines: string[], start: number): number {
  const base = indentOf(lines[start]!);
  let end = start;
  for (let i = start + 1; i < lines.length && i <= start + MAX_BODY; i++) {
    const text = lines[i]!;
    if (text.trim() === "") continue;
    if (indentOf(text) <= base) break;
    end = i;
  }
  return end;
}

/** The functions and methods declared in a file, in line order. Pure. */
export function findFunctions(path: string, content: string): FnDecl[] {
  const lang = langOf(path);
  if (lang === null) return [];
  const lines = content.split("\n");
  const out: FnDecl[] = [];
  for (let i = 0; i < lines.length; i++) {
    const text = lines[i]!;
    let name: string | null = null;
    for (const re of DECLS[lang]) {
      const m = re.exec(text);
      if (m && !NOT_NAMES.has(m[1]!)) {
        name = m[1]!;
        break;
      }
    }
    if (!name) continue;
    const end = lang === "python" ? indentEnd(lines, i) : braceEnd(lines, i);
    out.push({ name, line: i + 1, end: end + 1 });
  }
  // A declaration at the same or a shallower indent ends the one before it,
  // whatever a miscounted bracket said.
  for (let a = 0; a < out.length; a++) {
    const indent = indentOf(lines[out[a]!.line - 1]!);
    for (let b = a + 1; b < out.length && out[b]!.line <= out[a]!.end; b++) {
      if (indentOf(lines[out[b]!.line - 1]!) <= indent) {
        out[a]!.end = out[b]!.line - 1;
        break;
      }
    }
  }
  return out;
}

/**
 * The declarations not inside another one: top-level functions and class
 * methods. A closure inside a function is part of it, not a node of its own.
 * `fns` is in line order. Pure.
 */
export function topLevel(fns: FnDecl[]): FnDecl[] {
  const out: FnDecl[] = [];
  let cover = 0;
  for (const f of fns) {
    if (f.line <= cover) continue;
    out.push(f);
    cover = f.end;
  }
  return out;
}

/** Code with comments and string contents blanked, so names in them don't count. Pure. */
export function codeOnly(line: string): string {
  const t = line.trimStart();
  if (t.startsWith("*") || t.startsWith("/*") || t.startsWith("#")) return "";
  return line.replace(/(["'`])(?:\\.|(?!\1).)*\1/g, '""').replace(/\/\/.*$|\/\*.*?\*\//g, "");
}

/** The innermost declaration containing `line`, or null. `fns` is in line order. */
export function ownerOf(fns: FnDecl[], line: number): FnDecl | null {
  let best: FnDecl | null = null;
  for (const f of fns) {
    if (f.line > line) break;
    if (line <= f.end && (!best || f.line >= best.line)) best = f;
  }
  return best;
}

/** New-side line numbers the diff touched: added lines, and where lines were removed. Pure. */
export function changedLines(file: FileDiff): Set<number> {
  const out = new Set<number>();
  for (const h of file.hunks) {
    let n = h.newStart;
    for (const l of h.lines) {
      if (l.startsWith("+")) out.add(n++);
      else if (l.startsWith("-")) out.add(n);
      else if (!l.startsWith("\\")) n++;
    }
  }
  return out;
}

type Parsed = { path: string; lines: string[]; fns: FnDecl[]; imports: Set<string> };

/**
 * The call graph among `files`' changed functions, from already-read
 * contents. Nodes are top-level functions and methods with a changed line in
 * them. One refers to another when its lines name it outside comments and
 * strings, and not as a property (`x.name`, though `this.name` counts). A
 * name resolves to the same file's function, else to one in a file it
 * imports. Pure.
 */
export function buildCallGraph(files: { file: FileDiff; content: string }[]): CallGraph {
  const known = new Set(files.map((f) => f.file.path));
  const parsed: Parsed[] = [];
  const nodes: FnNode[] = [];
  const nodeOf = new Map<string, FnNode>();
  for (const { file, content } of files) {
    const fns = topLevel(findFunctions(file.path, content));
    if (fns.length === 0) continue;
    const imports = new Set<string>();
    for (const spec of extractSpecifiers(file.path, content)) {
      for (const t of resolveSpecifier(file.path, spec, known)) imports.add(t);
    }
    parsed.push({ path: file.path, lines: content.split("\n"), fns, imports });
    const changed = new Set<FnDecl>();
    for (const n of changedLines(file)) {
      const f = ownerOf(fns, n);
      if (f) changed.add(f);
    }
    for (const f of fns) {
      if (!changed.has(f)) continue;
      const node: FnNode = {
        id: `${file.path}:${f.line}`,
        path: file.path,
        name: f.name,
        line: f.line,
      };
      nodes.push(node);
      nodeOf.set(`${file.path}\0${f.line}`, node);
    }
  }

  const byName = new Map<string, FnNode[]>();
  for (const n of nodes) {
    const list = byName.get(n.name);
    if (list) list.push(n);
    else byName.set(n.name, [n]);
  }
  if (byName.size === 0) return { nodes, edges: [] };
  // Every changed name at once; the longest first so a prefix can't shadow it.
  const names = [...byName.keys()].sort((a, b) => b.length - a.length);
  // A name, but not a property (`x.name`, `f().name`); `this.name`, `self.name`
  // and a spread `...name` count.
  const nameRe = new RegExp(
    `(?<![\\w$])(?:(?<=\\b(?:this|self)\\.)|(?<![\\w$)\\]]\\.))(?:${names.map(escapeRe).join("|")})(?![\\w$])`,
    "g",
  );

  const edges = new Set<string>();
  for (const p of parsed) {
    for (const f of p.fns) {
      const from = nodeOf.get(`${p.path}\0${f.line}`);
      if (!from) continue;
      // Top-level declarations don't nest, so every line in range is f's own.
      for (let n = f.line; n <= f.end; n++) {
        // The declaring line names the function itself.
        const raw = n === f.line ? p.lines[n - 1]!.replace(f.name, "") : p.lines[n - 1]!;
        for (const m of codeOnly(raw).matchAll(nameRe)) {
          const to = resolve(byName.get(m[0])!, p);
          if (to && to !== from) edges.add(`${from.id}\0${to.id}`);
        }
      }
    }
  }
  return {
    nodes,
    edges: [...edges].map((e) => {
      const [from, to] = e.split("\0") as [string, string];
      return { from, to };
    }),
  };
}

function resolve(candidates: FnNode[], from: Parsed): FnNode | null {
  const local = candidates.filter((c) => c.path === from.path);
  if (local.length > 0) return local[0]!;
  const imported = candidates.filter((c) => from.imports.has(c.path));
  return imported.length === 1 ? imported[0]! : null;
}

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** The call graph of the changed functions in `files`, read from the new side. */
export async function computeCalls(mode: DiffMode, files: FileDiff[]): Promise<CallGraph> {
  const read = await Promise.all(
    files.map(async (file) => {
      if (file.binary || file.status === "deleted" || langOf(file.path) === null) return null;
      const content = await loadFile(mode, file.path, "new");
      return content.kind === "text" ? { file, content: content.content } : null;
    }),
  );
  return buildCallGraph(read.filter((r) => r !== null));
}
