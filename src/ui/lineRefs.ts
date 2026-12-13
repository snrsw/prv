/**
 * Code locations in agent text — `src/app.ts:42`, `src/app.ts:42-50`,
 * `app.ts#L42` — turned into links that jump to that line of the diff.
 *
 * The agent only writes text; prv decides what is a link. A location counts
 * only when its path names a file in the current diff, so anything else stays
 * plain text and an answer in an unexpected shape still reads as before.
 */

import { createContext } from "react";
import type { FileDiff, FileSide } from "./types";

/** Where a location points: a file as named on `side`, as revealLine takes it. */
export type LineRefTarget = { path: string; side: FileSide };

/** One location found in text. `end` is set for a range. */
export type LineRef = LineRefTarget & { line: number; end?: number };

/** Text split around the locations in it, in order. */
export type LineRefSegment = string | (LineRef & { text: string });

/**
 * The diff's files by the names an agent may use for them: each file's path
 * (on the new side, or the old side for a deleted file) and a renamed file's
 * old path (on the old side).
 */
export type PathIndex = ReadonlyMap<string, LineRefTarget>;

/** Index the files of a diff for `resolvePath`. Pure. */
export function buildPathIndex(
  files: readonly Pick<FileDiff, "path" | "oldPath" | "status">[],
): PathIndex {
  const index = new Map<string, LineRefTarget>();
  for (const f of files) {
    index.set(f.path, { path: f.path, side: f.status === "deleted" ? "old" : "new" });
  }
  for (const f of files) {
    // A file's own path wins over another file's old path.
    if (f.oldPath && f.oldPath !== f.path && !index.has(f.oldPath)) {
      index.set(f.oldPath, { path: f.oldPath, side: "old" });
    }
  }
  return index;
}

/**
 * The diff file a written path means, or null. An exact path matches first;
 * otherwise a path written longer (absolute, `./src/a.ts`, git's `b/src/a.ts`)
 * or shorter (`a.ts`, `ui/a.ts`) matches when exactly one file fits. Pure.
 */
export function resolvePath(index: PathIndex, written: string): LineRefTarget | null {
  const exact = index.get(written);
  if (exact) return exact;
  const name = written.replace(/^\.\//, "");
  if (name === "") return null;
  let found: LineRefTarget | null = null;
  for (const [path, target] of index) {
    const fits = path === name || path.endsWith(`/${name}`) || name.endsWith(`/${path}`);
    if (!fits) continue;
    if (found && found.path !== target.path) return null;
    found = target;
  }
  return found;
}

/**
 * A path, then `:line` or `:start-end` (a trailing `:column` is allowed and
 * ignored), or GitHub's `#Lline` / `#Lstart-Lend`. The path must not continue
 * a longer word, URL or path on its left.
 */
const LOCATION =
  /(?<![\w./@+~:-])([\w./@+~-]*[\w])(?::(\d+)(?:[-–](\d+))?(?::\d+)?|#L(\d+)(?:-L?(\d+))?)(?![\w])/g;

/**
 * Split `text` around the locations in it that name a file in `index`.
 * Locations that name no such file, or line 0, stay in the text. Pure.
 */
export function splitLineRefs(text: string, index: PathIndex): LineRefSegment[] {
  const out: LineRefSegment[] = [];
  let last = 0;
  for (const m of text.matchAll(LOCATION)) {
    const target = resolvePath(index, m[1]!);
    const line = Number(m[2] ?? m[4]);
    if (!target || !(line >= 1)) continue;
    const endText = m[3] ?? m[5];
    const end = endText === undefined ? undefined : Number(endText);
    if (m.index > last) out.push(text.slice(last, m.index));
    out.push({
      ...target,
      line,
      ...(end !== undefined && end > line ? { end } : {}),
      text: m[0],
    });
    last = m.index + m[0].length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

/** The tooltip on a location link. Pure. */
export function lineRefTitle(ref: LineRef): string {
  const lines = ref.end === undefined ? `line ${ref.line}` : `lines ${ref.line}–${ref.end}`;
  return `Show ${ref.path} ${lines}${ref.side === "old" ? " (base)" : ""} in the diff`;
}

/** What App gives the Markdown it renders for agents: the files and how to jump. */
export type LineRefs = {
  index: PathIndex;
  reveal: (ref: LineRef) => void;
};

/** null outside App (and when nothing is loaded): locations stay plain text. */
export const LineRefContext = createContext<LineRefs | null>(null);

export const LINE_REF_CLASS = "line-ref";

/** Text under these is left alone: links, code blocks, diagrams. */
const SKIP = "a, pre, svg, .mermaid-diagram, .mermaid-error";

/**
 * Wrap each location in the text under `root` in a link to the diff. `root`
 * holds Markdown that DOMPurify already sanitized; this only splits its text
 * nodes and adds <a> elements built here, whose text is the matched text, so
 * no agent-written markup is parsed. Links from an earlier call are unwrapped
 * first, so a new `index` re-decides them.
 */
export function linkifyLineRefs(root: HTMLElement, index: PathIndex): void {
  for (const a of root.querySelectorAll(`a.${LINE_REF_CLASS}`)) {
    a.replaceWith(document.createTextNode(a.textContent ?? ""));
  }
  root.normalize();
  if (index.size === 0) return;

  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const nodes: Text[] = [];
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    if (!n.parentElement?.closest(SKIP)) nodes.push(n as Text);
  }
  for (const node of nodes) {
    const parts = splitLineRefs(node.data, index);
    if (parts.length === 1 && typeof parts[0] === "string") continue;
    if (parts.length === 0) continue;
    const frag = document.createDocumentFragment();
    for (const part of parts) {
      if (typeof part === "string") {
        frag.append(part);
        continue;
      }
      const a = document.createElement("a");
      a.className = LINE_REF_CLASS;
      a.href = `#file-${part.path}`;
      a.title = lineRefTitle(part);
      a.dataset.path = part.path;
      a.dataset.side = part.side;
      a.dataset.line = String(part.line);
      if (part.end !== undefined) a.dataset.end = String(part.end);
      a.textContent = part.text;
      frag.append(a);
    }
    node.replaceWith(frag);
  }
}

/** The location a click on a link from linkifyLineRefs points at, or null. */
export function lineRefFromLink(el: Element): LineRef | null {
  const a = el.closest<HTMLElement>(`a.${LINE_REF_CLASS}`);
  if (!a) return null;
  const { path, side, line, end } = a.dataset;
  if (path === undefined || (side !== "new" && side !== "old")) return null;
  const n = Number(line);
  if (!(n >= 1)) return null;
  return { path, side, line: n, ...(end !== undefined ? { end: Number(end) } : {}) };
}
