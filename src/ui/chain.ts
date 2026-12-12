/** The chain through a focused node of a directed graph, for hover highlighting. */

type Edge = { from: string; to: string };

/**
 * Everything upstream of `focus` (what reaches it: A → B → focus) and
 * downstream (what it reaches: focus → C → D), not counting the focus, with
 * the edges on those paths.
 * Siblings, nodes linked only through a shared neighbour in the other
 * direction (A → X ← focus's caller), are left out. Cycles are fine. Pure.
 */
export function chainOf<E extends Edge>(
  edges: readonly E[],
  focus: string,
): {
  nodes: Set<string>;
  /** The nodes one edge from the focus, either way: its direct callers and callees. */
  direct: Set<string>;
  edges: Set<E>;
} {
  const out = new Map<string, E[]>();
  const into = new Map<string, E[]>();
  for (const e of edges) {
    (out.get(e.from) ?? out.set(e.from, []).get(e.from)!).push(e);
    (into.get(e.to) ?? into.set(e.to, []).get(e.to)!).push(e);
  }
  const down = walk(
    focus,
    (n) => out.get(n) ?? [],
    (e) => e.to,
  );
  const up = walk(
    focus,
    (n) => into.get(n) ?? [],
    (e) => e.from,
  );
  const nodes = new Set([...down.nodes, ...up.nodes]);
  nodes.delete(focus);
  const direct = new Set<string>();
  for (const e of out.get(focus) ?? []) if (e.to !== focus) direct.add(e.to);
  for (const e of into.get(focus) ?? []) if (e.from !== focus) direct.add(e.from);
  return { nodes, direct, edges: new Set([...down.edges, ...up.edges]) };
}

function walk<E extends Edge>(
  start: string,
  next: (node: string) => E[],
  other: (e: E) => string,
): { nodes: Set<string>; edges: Set<E> } {
  const nodes = new Set([start]);
  const seen = new Set<E>();
  const stack = [start];
  while (stack.length > 0) {
    for (const e of next(stack.pop()!)) {
      seen.add(e);
      const n = other(e);
      if (!nodes.has(n)) {
        nodes.add(n);
        stack.push(n);
      }
    }
  }
  return { nodes, edges: seen };
}
