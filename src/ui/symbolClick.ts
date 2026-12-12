import type { FileSide } from "./types";

/** A click on a name in a file card: the name, and the line it was clicked on. */
export type SymbolQuery = {
  name: string;
  /** The card's path (the new path for a renamed file). */
  cardPath: string;
  side: FileSide;
  line: number;
};

const IDENT_CHAR = /[\w$]/;
const IDENT = /^[A-Za-z_$][\w$]*$/;

/** The identifier in `text` that spans `offset`, or null. Pure. */
export function wordAt(text: string, offset: number): string | null {
  let lo = offset;
  let hi = offset;
  while (lo > 0 && IDENT_CHAR.test(text[lo - 1]!)) lo--;
  while (hi < text.length && IDENT_CHAR.test(text[hi]!)) hi++;
  const word = text.slice(lo, hi);
  return IDENT.test(word) ? word : null;
}

// Tokens highlight.js marks as not being a name worth looking up.
const SKIP_TOKENS =
  ".hljs-keyword, .hljs-string, .hljs-comment, .hljs-number, .hljs-literal, .hljs-regexp, .hljs-meta, .hljs-doctag";

const CODE = ".d2h-code-line-ctn, .file-line-code";

type CaretDoc = Document & {
  caretPositionFromPoint?: (x: number, y: number) => { offsetNode: Node; offset: number } | null;
  caretRangeFromPoint?: (x: number, y: number) => Range | null;
};

function caretAt(x: number, y: number): { node: Node; offset: number } | null {
  const doc = document as CaretDoc;
  if (doc.caretPositionFromPoint) {
    const p = doc.caretPositionFromPoint(x, y);
    return p ? { node: p.offsetNode, offset: p.offset } : null;
  }
  const r = doc.caretRangeFromPoint?.(x, y);
  return r ? { node: r.startContainer, offset: r.startOffset } : null;
}

function lineOfRow(row: HTMLElement): { side: FileSide; line: number } | null {
  const num = (el: Element | null | undefined) => {
    const s = el?.textContent?.trim();
    return s && /^\d+$/.test(s) ? Number(s) : null;
  };
  // Unified: one gutter cell holding both numbers; a context line counts as new.
  const unified = row.querySelector(".d2h-code-linenumber");
  if (unified) {
    const n = num(unified.querySelector(".line-num2"));
    if (n !== null) return { side: "new", line: n };
    const o = num(unified.querySelector(".line-num1"));
    return o !== null ? { side: "old", line: o } : null;
  }
  // Split: the column says the side.
  const split = row.querySelector(".d2h-code-side-linenumber");
  if (split) {
    const n = num(split);
    if (n === null) return null;
    const sides = Array.from(
      row.closest(".d2h-files-diff")?.querySelectorAll(".d2h-file-side-diff") ?? [],
    );
    const isNew = sides.indexOf(row.closest(".d2h-file-side-diff")!) === 1;
    return { side: isNew ? "new" : "old", line: n };
  }
  return null;
}

/**
 * The symbol a click landed on, or null when it was not a plain click on a
 * name in a card's code. Reads the caret under the pointer, so the code needs
 * no per-token markup: the cost is paid on click, not on render.
 */
export function symbolAtClick(e: MouseEvent): SymbolQuery | null {
  if (e.button !== 0 || e.shiftKey || e.altKey) return null;
  const target = e.target as Element | null;
  const code = target?.closest?.(CODE);
  const card = code?.closest<HTMLElement>(".file-card[data-path]");
  if (!code || !card) return null;
  // A drag that selected text is a selection, not a click.
  const sel = window.getSelection();
  if (sel && !sel.isCollapsed) return null;
  const caret = caretAt(e.clientX, e.clientY);
  if (!caret || caret.node.nodeType !== Node.TEXT_NODE || !code.contains(caret.node)) return null;
  if (caret.node.parentElement?.closest(SKIP_TOKENS)) return null;
  const name = wordAt(caret.node.textContent ?? "", caret.offset);
  if (!name) return null;

  let where: { side: FileSide; line: number } | null;
  const fileLine = code.closest<HTMLElement>(".file-line[data-line]");
  if (fileLine) {
    const body = fileLine.closest<HTMLElement>("[data-side]");
    where = {
      side: body?.dataset.side === "old" ? "old" : "new",
      line: Number(fileLine.dataset.line),
    };
  } else {
    const row = code.closest<HTMLElement>("tr");
    where = row ? lineOfRow(row) : null;
  }
  if (!where) return null;
  return { name, cardPath: card.dataset.path!, ...where };
}
