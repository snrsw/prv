import { describe, expect, test } from "bun:test";
import type { CallGraph } from "../shared/calls";
import { layoutCallGraph } from "./callGraphLayout";

const fn = (path: string, name: string, line: number) => ({
  id: `${path}:${line}`,
  path,
  name,
  line,
});

describe("layoutCallGraph", () => {
  const graph: CallGraph = {
    nodes: [
      fn("a.ts", "main", 1),
      fn("a.ts", "helper", 10),
      fn("a.ts", "late", 20),
      fn("b.ts", "util", 1),
      fn("c.ts", "alone", 1),
    ],
    edges: [
      { from: "a.ts:20", to: "a.ts:1" }, // late → main, in one file
      { from: "a.ts:1", to: "a.ts:10" }, // main → helper
      { from: "a.ts:1", to: "b.ts:1" }, // main → util, across files
    ],
  };
  const layout = layoutCallGraph(graph);
  const cluster = (p: string) => layout.clusters.find((c) => c.path === p)!;
  const node = (id: string) => layout.nodes.find((n) => n.id === id)!;

  test("one box per linked file; the caller's file above the callee's", () => {
    expect(layout.clusters.map((c) => c.path)).toEqual(["a.ts", "b.ts"]);
    expect(cluster("a.ts").y).toBeLessThan(cluster("b.ts").y);
  });

  test("functions sit inside their file's box, callers first", () => {
    const a = cluster("a.ts");
    for (const id of ["a.ts:1", "a.ts:10", "a.ts:20"]) {
      const n = node(id);
      expect(n.x).toBeGreaterThanOrEqual(a.x);
      expect(n.y + n.h).toBeLessThanOrEqual(a.y + a.h);
    }
    const order = layout.nodes.filter((n) => n.path === "a.ts").map((n) => n.id);
    expect(order).toEqual(["a.ts:20", "a.ts:1", "a.ts:10"]);
  });

  test("one file edge per pair of files with a call between them", () => {
    expect(layout.fileEdges.map(({ from, to }) => ({ from, to }))).toEqual([
      { from: "a.ts", to: "b.ts" },
    ]);
  });

  test("a file arrow that skips rows runs clear of every box", () => {
    // a → d skips the rows of b and c; a → b → c makes a three-row chain.
    const l = layoutCallGraph({
      nodes: [fn("a.ts", "f", 1), fn("b.ts", "g", 1), fn("c.ts", "h", 1), fn("d.ts", "k", 1)],
      edges: [
        { from: "a.ts:1", to: "b.ts:1" },
        { from: "b.ts:1", to: "c.ts:1" },
        { from: "c.ts:1", to: "d.ts:1" },
        { from: "a.ts:1", to: "d.ts:1" },
      ],
    });
    const route = l.fileEdges.find((e) => e.from === "a.ts" && e.to === "d.ts")!.points!;
    const first = route[0]!;
    const last = route[route.length - 1]!;
    const a = l.clusters.find((c) => c.path === "a.ts")!;
    const d = l.clusters.find((c) => c.path === "d.ts")!;
    expect(first[1]).toBe(a.y + a.h);
    expect(last[1]).toBe(d.y);
    // Every segment is straight, and none enters a box but at its two ends.
    for (let i = 0; i + 1 < route.length; i++) {
      const [x1, y1] = route[i]!;
      const [x2, y2] = route[i + 1]!;
      expect(x1 === x2 || y1 === y2).toBe(true);
      for (const c of l.clusters) {
        const crosses =
          Math.max(x1, x2) > c.x &&
          Math.min(x1, x2) < c.x + c.w &&
          Math.max(y1, y2) > c.y &&
          Math.min(y1, y2) < c.y + c.h;
        expect(crosses).toBe(false);
      }
    }
  });

  test("files with no call are listed, not drawn", () => {
    expect(layout.unlinked).toEqual(["c.ts:1"]);
  });

  test("a file whose calls stay inside it gets a box in the last row", () => {
    const l = layoutCallGraph({
      nodes: [fn("a.ts", "f", 1), fn("a.ts", "g", 5), fn("b.ts", "h", 1), fn("c.ts", "k", 1)],
      edges: [
        { from: "a.ts:1", to: "a.ts:5" },
        { from: "b.ts:1", to: "c.ts:1" },
      ],
    });
    const y = (p: string) => l.clusters.find((c) => c.path === p)!.y;
    expect(y("a.ts")).toBeGreaterThan(y("c.ts"));
  });

  test("an empty graph is empty", () => {
    expect(layoutCallGraph({ nodes: [], edges: [] })).toMatchObject({
      clusters: [],
      width: 0,
      height: 0,
    });
  });
});
