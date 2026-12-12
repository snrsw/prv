/** Layout of the Calls view: the changed functions grouped into one box per file. */

import type { DepEdges } from "../deps/graph";
import type { CallGraph } from "../shared/calls";
import { layoutDepGraph, NODE_H, NODE_W } from "./depGraphLayout";

export type Box = { x: number; y: number; w: number; h: number };
export type ClusterBox = Box & { path: string };
export type FnBox = Box & { id: string; path: string };
export type CallLayout = {
  clusters: ClusterBox[];
  nodes: FnBox[];
  edges: { from: string; to: string }[];
  /** One per pair of files with a call between them, by path. */
  fileEdges: { from: string; to: string }[];
  width: number;
  height: number;
  /** Functions of files with no call to or from another changed function. */
  unlinked: string[];
};

/** Inside a file box: padding, the header with the file name, and the gap between functions. */
export const CLUSTER_PAD = 6;
export const CLUSTER_HEAD = 18;
const FN_GAP = 4;
const CLUSTER_W = NODE_W + CLUSTER_PAD * 2;
const GAP_X = 16;
// Room between rows for the file-to-file arrows.
const GAP_Y = 40;
const GAP_WRAP = 12;
const PAD = 8;

/**
 * Files are boxes, placed like the Graph view places files: a file whose
 * functions call into another sits above it, in rows by the longest such
 * chain, wrapped to `maxWidth`. Files whose calls stay inside them come in a
 * last row. Inside a box, callers come before the functions they call, then
 * line order. Files with no call at all are left out and listed. Pure.
 */
export function layoutCallGraph(graph: CallGraph, maxWidth = Infinity): CallLayout {
  const byId = new Map(graph.nodes.map((n) => [n.id, n]));
  const pathOf = (id: string) => byId.get(id)!.path;
  const fileEdges: DepEdges = {};
  const linkedFiles = new Set<string>();
  for (const e of graph.edges) {
    const a = pathOf(e.from);
    const b = pathOf(e.to);
    linkedFiles.add(a).add(b);
    if (a !== b && !(fileEdges[a] ??= []).includes(b)) fileEdges[a]!.push(b);
  }
  const files = [...new Set(graph.nodes.map((n) => n.path))];

  // Order the files with the Graph view's layering, read back as (row, x).
  const fileLayout = layoutDepGraph(files, fileEdges);
  const layers: string[][] = [];
  for (const n of [...fileLayout.nodes].sort((a, b) => a.layer - b.layer || a.x - b.x)) {
    (layers[n.layer] ??= []).push(n.path);
  }
  const placed = new Set(fileLayout.nodes.map((n) => n.path));
  const selfOnly = files.filter((p) => linkedFiles.has(p) && !placed.has(p)).sort();
  if (selfOnly.length > 0) layers.push(selfOnly);

  const fnsOf = (path: string) => orderInFile(graph, path);
  const heightOf = (count: number) =>
    CLUSTER_HEAD + CLUSTER_PAD + count * NODE_H + (count - 1) * FN_GAP + CLUSTER_PAD;

  const perRow = Math.max(1, Math.floor((maxWidth - PAD * 2 + GAP_X) / (CLUSTER_W + GAP_X)));
  const widest = Math.min(perRow, Math.max(0, ...layers.map((l) => l.length)));
  const width = widest === 0 ? 0 : PAD * 2 + widest * CLUSTER_W + (widest - 1) * GAP_X;

  const clusters: ClusterBox[] = [];
  const nodes: FnBox[] = [];
  let y = PAD;
  layers.forEach((layer, i) => {
    if (i > 0) y += GAP_Y - GAP_WRAP;
    for (let start = 0; start < layer.length; start += perRow) {
      const row = layer.slice(start, start + perRow);
      const rowW = row.length * CLUSTER_W + (row.length - 1) * GAP_X;
      const left = (width - rowW) / 2;
      let rowH = 0;
      row.forEach((path, j) => {
        const fns = fnsOf(path);
        const x = left + j * (CLUSTER_W + GAP_X);
        const h = heightOf(fns.length);
        clusters.push({ path, x, y, w: CLUSTER_W, h });
        fns.forEach((id, k) =>
          nodes.push({
            id,
            path,
            x: x + CLUSTER_PAD,
            y: y + CLUSTER_HEAD + CLUSTER_PAD + k * (NODE_H + FN_GAP),
            w: NODE_W,
            h: NODE_H,
          }),
        );
        rowH = Math.max(rowH, h);
      });
      y += rowH + GAP_WRAP;
    }
  });
  const height = clusters.length === 0 ? 0 : y - GAP_WRAP + PAD;
  const unlinked = graph.nodes.filter((n) => !linkedFiles.has(n.path)).map((n) => n.id);
  const fileEdgeList = Object.entries(fileEdges).flatMap(([from, tos]) =>
    tos.sort().map((to) => ({ from, to })),
  );
  return {
    clusters,
    nodes,
    edges: graph.edges,
    fileEdges: fileEdgeList,
    width,
    height,
    unlinked,
  };
}

/** A file's functions, callers before the functions they call (within the file), then by line. */
function orderInFile(graph: CallGraph, path: string): string[] {
  const fns = graph.nodes.filter((n) => n.path === path).sort((a, b) => a.line - b.line);
  const ids = new Set(fns.map((n) => n.id));
  const calls = new Map<string, string[]>();
  for (const e of graph.edges) {
    if (ids.has(e.from) && ids.has(e.to))
      (calls.get(e.to) ?? calls.set(e.to, []).get(e.to)!).push(e.from);
  }
  // Depth: the longest chain of callers above a function; cycles stop at a repeat.
  const depth = new Map<string, number>();
  const visiting = new Set<string>();
  const depthOf = (id: string): number => {
    const known = depth.get(id);
    if (known !== undefined) return known;
    if (visiting.has(id)) return 0;
    visiting.add(id);
    const callers = calls.get(id) ?? [];
    const d = callers.length === 0 ? 0 : 1 + Math.max(...callers.map(depthOf));
    visiting.delete(id);
    depth.set(id, d);
    return d;
  };
  return fns
    .map((n, i) => ({ id: n.id, d: depthOf(n.id), i }))
    .sort((a, b) => a.d - b.d || a.i - b.i)
    .map((x) => x.id);
}
