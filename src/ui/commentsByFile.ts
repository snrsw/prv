import type { Comment } from "../shared/comments";

export const NO_COMMENTS: Comment[] = [];

/**
 * Group comments by file, reusing `prev`'s array for every file whose
 * comments are unchanged (same objects, same order). The diff cards are
 * memoized and their DOM-wide layout effects key on this array, so a file
 * whose comments did not change must get the very same array back; else
 * every card re-anchors on every App render and a large diff freezes. Pure.
 */
export function groupCommentsByFile(
  comments: Comment[],
  prev: Map<string, Comment[]>,
): Map<string, Comment[]> {
  const fresh = new Map<string, Comment[]>();
  for (const c of comments) {
    const list = fresh.get(c.file);
    if (list) list.push(c);
    else fresh.set(c.file, [c]);
  }
  const out = new Map<string, Comment[]>();
  for (const [file, list] of fresh) {
    const old = prev.get(file);
    out.set(file, old && sameItems(old, list) ? old : list);
  }
  return out;
}

function sameItems(a: Comment[], b: Comment[]): boolean {
  return a.length === b.length && a.every((c, i) => c === b[i]);
}
