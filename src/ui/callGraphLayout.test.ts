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
    expect(layout.fileEdges).toEqual([{ from: "a.ts", to: "b.ts" }]);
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
