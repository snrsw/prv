/** Arranges changed files by their import relations for the sidebar's Deps view. */

import type { DepEdges } from "../deps/graph";

export type DepNode = {
  path: string;
  children: DepNode[];
  /** Already shown, with its imports, earlier in the forest; this row has no children. */
  repeat?: boolean;
  /** Imports one of its own ancestors in the forest (an import cycle). */
  cycle?: boolean;
};

export type DepForest = {
  /** Files that import or are imported by another listed file. */
  roots: DepNode[];
  /** Files with no import relation to any other listed file. */
  unlinked: string[];
};

/**
 * Roots are the files no other listed file imports, so the reader starts at
 * entry points and descends into what they use. A file imported from several
 * places is expanded the first time and marked `repeat` after. Edges to files
 * outside `paths` are dropped, so a filter narrows the graph too.
 */
export function buildDepForest(
  paths: string[],
  edges: DepEdges,
  /** Order of roots and of each node's children; by default tests last, then by path. */
  order: (a: string, b: string) => number = byPathTestsLast,
): DepForest {
  const listed = new Set(paths);
  const out = new Map<string, string[]>();
  const importedBy = new Map<string, number>();
  for (const from of paths) {
    const tos = (edges[from] ?? []).filter((t) => listed.has(t) && t !== from).sort(order);
    if (tos.length === 0) continue;
    out.set(from, tos);
    for (const t of tos) importedBy.set(t, (importedBy.get(t) ?? 0) + 1);
  }
  const isLinked = (p: string) => out.has(p) || importedBy.has(p);
  const linked = paths.filter(isLinked).sort(order);

  const expanded = new Set<string>();
  const visit = (path: string, ancestors: Set<string>): DepNode => {
    if (ancestors.has(path)) return { path, children: [], cycle: true };
    if (expanded.has(path)) return { path, children: [], repeat: true };
    expanded.add(path);
    const next = new Set(ancestors).add(path);
    return { path, children: (out.get(path) ?? []).map((t) => visit(t, next)) };
  };

  const roots: DepNode[] = [];
  for (const p of linked) {
    if (!importedBy.has(p)) roots.push(visit(p, new Set()));
  }
  // Files only reachable through a cycle have no importer-free entry: start at the first one left.
  for (const p of linked) {
    if (!expanded.has(p)) roots.push(visit(p, new Set()));
  }

  return { roots, unlinked: paths.filter((p) => !isLinked(p)).sort(order) };
}

/** Tests come last, so a module expands under the code that uses it rather than under its test. */
function byPathTestsLast(a: string, b: string): number {
  return Number(isTestFile(a)) - Number(isTestFile(b)) || a.localeCompare(b);
}

export function isTestFile(path: string): boolean {
  return /[._](test|spec)\.[^/]+$|_test\.go$|(^|\/)(test_[^/]+\.py|__tests__\/)/.test(path);
}
