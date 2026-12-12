/** Layout of the Calls view: the changed functions grouped into one box per file. */

import type { DepEdges } from "../deps/graph";
import type { CallGraph } from "../shared/calls";
import { layoutDepGraph, NODE_H, NODE_W } from "./depGraphLayout";

export type Box = { x: number; y: number; w: number; h: number };
export type ClusterBox = Box & { path: string; /** Its row, top first. */ row: number };
export type FnBox = Box & { id: string; path: string };
/** A file arrow; `points` is its route through the gaps, or null for one drawn as a curve. */
export type FileEdge = { from: string; to: string; points: [number, number][] | null };
export type CallLayout = {
  clusters: ClusterBox[];
  nodes: FnBox[];
  edges: { from: string; to: string }[];
  /** One per pair of files with a call between them, by path. */
  fileEdges: FileEdge[];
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
  const rows: Row[] = [];
  let y = PAD;
  layers.forEach((layer, i) => {
    if (i > 0) y += GAP_Y - GAP_WRAP;
    for (let start = 0; start < layer.length; start += perRow) {
      const row = layer.slice(start, start + perRow);
      const rowW = row.length * CLUSTER_W + (row.length - 1) * GAP_X;
      const left = (width - rowW) / 2;
      let rowH = 0;
      const placedRow: ClusterBox[] = [];
      row.forEach((path, j) => {
        const fns = fnsOf(path);
        const x = left + j * (CLUSTER_W + GAP_X);
        const h = heightOf(fns.length);
        const box = { path, x, y, w: CLUSTER_W, h, row: rows.length };
        clusters.push(box);
        placedRow.push(box);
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
      rows.push({ top: y, bottom: y + rowH, boxes: placedRow });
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
    fileEdges: routeFileEdges(fileEdgeList, clusters, rows, width),
    width,
    height,
    unlinked,
  };
}

type Row = { top: number; bottom: number; boxes: ClusterBox[] };
type Edge = { from: string; to: string };

/** Corner radius of a routed arrow, and the spacing between arrows sharing a gap or lane. */
const STEP = 4;

/**
 * Orthogonal routes for the file arrows, kept in the gaps so none passes
 * behind a box. A downward arrow leaves the bottom of its source, runs along
 * the gap under the source's row, and, when rows lie between, down a lane
 * clear of every box in them, then along the gap over the target's row and
 * into the target's top. Arrows at one box edge are spread across it, and
 * arrows sharing a gap or lane are offset from each other. An arrow to the
 * same row or one above (a cycle) gets no route; it is drawn as a curve.
 */
export function routeFileEdges(
  edges: Edge[],
  clusters: ClusterBox[],
  rows: Row[],
  width: number,
): FileEdge[] {
  const box = new Map(clusters.map((c) => [c.path, c]));
  const ports = new Map<string, { out: number; in: number }>();
  const spread = (key: (e: Edge) => string, other: (e: Edge) => string, side: "out" | "in") => {
    const groups = new Map<string, Edge[]>();
    for (const e of edges) {
      const k = key(e);
      const list = groups.get(k);
      if (list) list.push(e);
      else groups.set(k, [e]);
    }
    for (const list of groups.values()) {
      list.sort((a, b) => box.get(other(a))!.x - box.get(other(b))!.x);
      list.forEach((e, i) => {
        const k = `${e.from}\0${e.to}`;
        const p = ports.get(k) ?? { out: 0.5, in: 0.5 };
        p[side] = (i + 1) / (list.length + 1);
        ports.set(k, p);
      });
    }
  };
  spread(
    (e) => e.from,
    (e) => e.to,
    "out",
  );
  spread(
    (e) => e.to,
    (e) => e.from,
    "in",
  );

  // Gap r lies under row r; it and each lane hand out offsets as arrows claim them.
  const gapMid = (r: number) =>
    (rows[r]!.bottom + (rows[r + 1]?.top ?? rows[r]!.bottom + GAP_Y)) / 2;
  const gapRoom = (r: number) =>
    Math.max(0, ((rows[r + 1]?.top ?? rows[r]!.bottom + GAP_Y) - rows[r]!.bottom) / 2 - STEP);
  const used = new Map<string, number>();
  const claim = (key: string, room: number) => {
    const k = used.get(key) ?? 0;
    used.set(key, k + 1);
    const off = Math.ceil(k / 2) * STEP * (k % 2 === 0 ? 1 : -1);
    return Math.max(-room, Math.min(room, off));
  };
  const laneCandidates = (from: number, to: number): number[] => {
    const xs = [PAD / 2, width - PAD / 2];
    for (let r = from; r <= to; r++) {
      const boxes = rows[r]!.boxes;
      xs.push(boxes[0]!.x - GAP_X / 2);
      for (const b of boxes) xs.push(b.x + b.w + GAP_X / 2);
    }
    return xs.filter(
      (x) =>
        x >= 0 &&
        x <= width &&
        rows
          .slice(from, to + 1)
          .every((row) => row.boxes.every((b) => x < b.x - 2 || x > b.x + b.w + 2)),
    );
  };

  return edges.map((e) => {
    const a = box.get(e.from)!;
    const b = box.get(e.to)!;
    if (b.row <= a.row) return { ...e, points: null };
    const p = ports.get(`${e.from}\0${e.to}`)!;
    const x1 = a.x + a.w * p.out;
    const x2 = b.x + b.w * p.in;
    const g1 = gapMid(a.row) + claim(`g${a.row}`, gapRoom(a.row));
    if (b.row === a.row + 1) {
      return {
        ...e,
        points: [
          [x1, a.y + a.h],
          [x1, g1],
          [x2, g1],
          [x2, b.y],
        ],
      };
    }
    const lanes = laneCandidates(a.row + 1, b.row - 1);
    const lane =
      lanes.sort(
        (u, v) => Math.abs(u - x1) + Math.abs(u - x2) - (Math.abs(v - x1) + Math.abs(v - x2)),
      )[0] ?? width - PAD / 2;
    const x = lane + claim(`l${Math.round(lane)}`, GAP_X / 2 - 2);
    const g2 = gapMid(b.row - 1) + claim(`g${b.row - 1}`, gapRoom(b.row - 1));
    return {
      ...e,
      points: [
        [x1, a.y + a.h],
        [x1, g1],
        [x, g1],
        [x, g2],
        [x2, g2],
        [x2, b.y],
      ],
    };
  });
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
