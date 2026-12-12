/** Layered layout of the changed files' import graph for the sidebar's Graph view. */

import type { DepEdges } from "../deps/graph";
import { isTestFile } from "./depForest";

export type GraphNode = { path: string; layer: number; x: number; y: number };
export type GraphEdge = {
  from: string;
  to: string;
  /** Closes an import cycle: drawn upward and dashed. */
  back: boolean;
};
export type GraphLayout = {
  nodes: GraphNode[];
  edges: GraphEdge[];
  width: number;
  height: number;
  /** Files with no import relation to any other listed file. */
  unlinked: string[];
};

export const NODE_W = 124;
export const NODE_H = 26;
const GAP_X = 10;
const GAP_Y = 34;
/** Between the rows of one wrapped layer. */
const GAP_WRAP = 8;
const PAD = 8;

/**
 * Importers sit above what they import: a file's layer is the longest import
 * chain leading to it, so every edge points down. Cycles are broken at their
 * DFS back edge, which is kept as a `back` edge. Within a layer, nodes are
 * ordered by the mean position of their neighbours above, to cut crossings.
 * Edges to files outside `paths` are dropped.
 */
export function layoutDepGraph(paths: string[], edges: DepEdges, maxWidth = Infinity): GraphLayout {
  const listed = new Set(paths);
  const out = new Map<string, string[]>();
  for (const from of [...paths].sort()) {
    const tos = (edges[from] ?? []).filter((t) => listed.has(t) && t !== from).sort();
    if (tos.length > 0) out.set(from, tos);
  }
  const imported = new Set([...out.values()].flat());
  // Tests go last, as in the Deps view, so code takes the left of each row.
  const linked = paths
    .filter((p) => out.has(p) || imported.has(p))
    .sort((a, b) => Number(isTestFile(a)) - Number(isTestFile(b)) || a.localeCompare(b));

  // Mark back edges with a DFS from the importer-free files first.
  const state = new Map<string, "open" | "done">();
  const back = new Set<string>();
  const dfs = (p: string) => {
    state.set(p, "open");
    for (const t of out.get(p) ?? []) {
      const s = state.get(t);
      if (s === "open") back.add(`${p}\0${t}`);
      else if (s === undefined) dfs(t);
    }
    state.set(p, "done");
  };
  for (const p of linked) if (!imported.has(p) && !state.has(p)) dfs(p);
  for (const p of linked) if (!state.has(p)) dfs(p);

  const forward = (p: string) => (out.get(p) ?? []).filter((t) => !back.has(`${p}\0${t}`));
  const preds = new Map<string, string[]>(linked.map((p) => [p, []]));
  for (const p of linked) for (const t of forward(p)) preds.get(t)!.push(p);

  // Longest-path layering over the acyclic forward edges.
  const layer = new Map<string, number>();
  const layerOf = (p: string): number => {
    const known = layer.get(p);
    if (known !== undefined) return known;
    const ps = preds.get(p)!;
    const l = ps.length === 0 ? 0 : 1 + Math.max(...ps.map(layerOf));
    layer.set(p, l);
    return l;
  };
  const layers: string[][] = [];
  for (const p of linked) (layers[layerOf(p)] ??= []).push(p);

  // Barycenter ordering, top to bottom; each layer starts sorted by path.
  const pos = new Map<string, number>();
  layers.forEach((row, i) => {
    if (i > 0) {
      const bary = (p: string) => {
        const ps = preds.get(p)!.filter((q) => pos.has(q));
        return ps.length ? ps.reduce((s, q) => s + pos.get(q)!, 0) / ps.length : Infinity;
      };
      row.sort((a, b) => bary(a) - bary(b) || linked.indexOf(a) - linked.indexOf(b));
    }
    row.forEach((p, j) => pos.set(p, j));
  });

  // A layer wider than `maxWidth` wraps onto extra rows. No edge joins two
  // files of one layer, so the wrap only adds height.
  const perRow = Math.max(1, Math.floor((maxWidth - PAD * 2 + GAP_X) / (NODE_W + GAP_X)));
  const rowsOf = (layerRow: string[]) => {
    const out: string[][] = [];
    for (let i = 0; i < layerRow.length; i += perRow) out.push(layerRow.slice(i, i + perRow));
    return out;
  };
  const widest = Math.min(perRow, Math.max(0, ...layers.map((r) => r.length)));
  const width = widest === 0 ? 0 : PAD * 2 + widest * NODE_W + (widest - 1) * GAP_X;
  const nodes: GraphNode[] = [];
  let y = PAD;
  layers.forEach((layerRow, i) => {
    if (i > 0) y += GAP_Y - GAP_WRAP;
    for (const row of rowsOf(layerRow)) {
      const rowW = row.length * NODE_W + (row.length - 1) * GAP_X;
      const left = (width - rowW) / 2;
      row.forEach((path, j) => nodes.push({ path, layer: i, x: left + j * (NODE_W + GAP_X), y }));
      y += NODE_H + GAP_WRAP;
    }
  });
  const height = nodes.length === 0 ? 0 : y - GAP_WRAP + PAD;

  const graphEdges: GraphEdge[] = [...out].flatMap(([from, tos]) =>
    tos.map((to) => ({ from, to, back: back.has(`${from}\0${to}`) })),
  );
  return {
    nodes,
    edges: graphEdges,
    width,
    height,
    unlinked: paths.filter((p) => !linked.includes(p)).sort(),
  };
}
