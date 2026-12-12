import type { SymbolHit } from "../shared/symbols";
import type { FileSide } from "./types";

/** Where a lookup started: the file (as named on its side) and line clicked. */
export type SymbolOrigin = { path: string; line: number };

/**
 * Definitions, best first: the clicked file's own (the nearest one at or
 * above the click, as a scope would resolve a local), then those in changed
 * files, then the rest in path order. Pure.
 */
export function rankDefinitions(
  defs: SymbolHit[],
  origin: SymbolOrigin,
  changed: ReadonlySet<string>,
): SymbolHit[] {
  const tier = (h: SymbolHit) => (h.path === origin.path ? 0 : changed.has(h.path) ? 1 : 2);
  const local = (h: SymbolHit) =>
    // At or above the click: closest first; below it: after them, closest first.
    h.line <= origin.line ? origin.line - h.line : 1e9 + h.line - origin.line;
  return defs
    .map((h, i) => ({ h, i }))
    .sort((a, b) => {
      const t = tier(a.h) - tier(b.h);
      if (t !== 0) return t;
      if (tier(a.h) === 0) return local(a.h) - local(b.h);
      return a.i - b.i;
    })
    .map(({ h }) => h);
}

/**
 * The definition a click should jump to, or null to leave the choice to the
 * reader: one in the clicked file, or the only one there is. A click on the
 * definition itself goes nowhere. Takes ranked definitions. Pure.
 */
export function jumpTarget(ranked: SymbolHit[], origin: SymbolOrigin): SymbolHit | null {
  const best = ranked[0];
  if (!best) return null;
  if (best.path !== origin.path && ranked.length > 1) return null;
  if (best.path === origin.path && best.line === origin.line) return null;
  return best;
}

const indentOf = (s: string) => s.length - s.trimStart().length;

/**
 * The last line (1-based, inclusive) of the snippet that shows a definition
 * starting at `line`: its body, ending at the closing line back at the
 * declaration's indent, at a blank line, at the next statement at the
 * declaration's level, or after `max` lines. Pure.
 */
export function definitionSnippetEnd(lines: string[], line: number, max = 8): number {
  const first = lines[line - 1];
  if (first === undefined) return line;
  const base = indentOf(first);
  const last = Math.min(lines.length, line + max - 1);
  for (let n = line + 1; n <= last; n++) {
    const text = lines[n - 1]!;
    if (text.trim() === "") return n - 1;
    if (indentOf(text) <= base) {
      // A closer (`}`, `)`, `end`) belongs to the definition; anything else starts the next one.
      return /^\s*(?:[}\])]|end\b)/.test(text) ? n : n - 1;
    }
  }
  return last;
}

/** Hits grouped by file, the clicked file first, then changed files, then path order. Pure. */
export function groupByFile(
  hits: SymbolHit[],
  origin: SymbolOrigin,
  changed: ReadonlySet<string>,
): { path: string; hits: SymbolHit[] }[] {
  const groups = new Map<string, SymbolHit[]>();
  for (const h of hits) {
    const list = groups.get(h.path);
    if (list) list.push(h);
    else groups.set(h.path, [h]);
  }
  const tier = (p: string) => (p === origin.path ? 0 : changed.has(p) ? 1 : 2);
  return [...groups]
    .map(([path, hits]) => ({ path, hits }))
    .sort(
      (a, b) => tier(a.path) - tier(b.path) || (a.path < b.path ? -1 : a.path > b.path ? 1 : 0),
    );
}

/** The rendered row for `line` on `side` inside a file card, in either view. */
export function findLineRow(card: HTMLElement, side: FileSide, line: number): HTMLElement | null {
  const fileBody = card.querySelector<HTMLElement>("[data-side]");
  if (fileBody) {
    return fileBody.dataset.side === side
      ? fileBody.querySelector<HTMLElement>(`.file-line[data-line="${line}"]`)
      : null;
  }
  const text = String(line);
  const unifiedNum = side === "new" ? ".line-num2" : ".line-num1";
  for (const el of card.querySelectorAll<HTMLElement>(`.d2h-code-linenumber ${unifiedNum}`)) {
    if (el.textContent?.trim() === text) return el.closest("tr");
  }
  const column = card.querySelectorAll(".d2h-file-side-diff")[side === "new" ? 1 : 0];
  for (const el of column?.querySelectorAll<HTMLElement>(".d2h-code-side-linenumber") ?? []) {
    if (el.textContent?.trim() === text) return el.closest("tr");
  }
  return null;
}

const FLASH_CLASS = "prv-symbol-flash";

/** Scroll a row to the middle of the screen and flash it. */
export function revealRow(row: HTMLElement): void {
  row.scrollIntoView({ block: "center" });
  row.classList.remove(FLASH_CLASS);
  // Restart the animation when the same row is revealed twice in a row.
  void row.offsetWidth;
  row.classList.add(FLASH_CLASS);
  window.setTimeout(() => row.classList.remove(FLASH_CLASS), 1600);
}
