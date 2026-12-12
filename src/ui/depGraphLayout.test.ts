import { describe, expect, test } from "bun:test";
import { layoutDepGraph } from "./depGraphLayout";

const layers = (l: ReturnType<typeof layoutDepGraph>) => {
  const rows: string[][] = [];
  for (const n of [...l.nodes].sort((a, b) => a.x - b.x)) (rows[n.layer] ??= []).push(n.path);
  return rows;
};

describe("layoutDepGraph", () => {
  test("importers sit above what they import, on the longest chain", () => {
    const l = layoutDepGraph(["app.ts", "api.ts", "util.ts", "README.md"], {
      "app.ts": ["api.ts", "util.ts"],
      "api.ts": ["util.ts"],
    });
    expect(layers(l)).toEqual([["app.ts"], ["api.ts"], ["util.ts"]]);
    expect(l.unlinked).toEqual(["README.md"]);
    expect(l.edges.every((e) => !e.back)).toBe(true);
  });

  test("a cycle keeps every node and marks one back edge", () => {
    const l = layoutDepGraph(["a.ts", "b.ts"], { "a.ts": ["b.ts"], "b.ts": ["a.ts"] });
    expect(layers(l)).toEqual([["a.ts"], ["b.ts"]]);
    expect(l.edges.filter((e) => e.back)).toEqual([{ from: "b.ts", to: "a.ts", back: true }]);
  });

  test("children follow their parents' order to avoid crossings", () => {
    const l = layoutDepGraph(["a.ts", "b.ts", "a-dep.ts", "z-dep.ts"], {
      "a.ts": ["z-dep.ts"],
      "b.ts": ["a-dep.ts"],
    });
    expect(layers(l)).toEqual([
      ["a.ts", "b.ts"],
      ["z-dep.ts", "a-dep.ts"],
    ]);
  });

  test("a layer wider than maxWidth wraps onto more rows, tests last", () => {
    const l = layoutDepGraph(["a.test.ts", "b.ts", "c.ts", "lib.ts"], {
      "a.test.ts": ["lib.ts"],
      "b.ts": ["lib.ts"],
      "c.ts": ["lib.ts"],
    });
    const wrapped = layoutDepGraph(
      ["a.test.ts", "b.ts", "c.ts", "lib.ts"],
      { "a.test.ts": ["lib.ts"], "b.ts": ["lib.ts"], "c.ts": ["lib.ts"] },
      l.width - 1,
    );
    expect(wrapped.width).toBeLessThan(l.width);
    const ys = (layout: typeof l) =>
      new Set(layout.nodes.filter((n) => n.layer === 0).map((n) => n.y));
    expect(ys(l).size).toBe(1);
    expect(ys(wrapped).size).toBe(2);
    const top = [...wrapped.nodes]
      .filter((n) => n.layer === 0)
      .sort((a, b) => a.y - b.y || a.x - b.x);
    expect(top.map((n) => n.path)).toEqual(["b.ts", "c.ts", "a.test.ts"]);
    const lib = wrapped.nodes.find((n) => n.path === "lib.ts")!;
    expect(lib.y).toBeGreaterThan(Math.max(...top.map((n) => n.y)));
  });

  test("no nodes, no size", () => {
    const l = layoutDepGraph(["x.md"], {});
    expect(l.nodes).toEqual([]);
    expect([l.width, l.height]).toEqual([0, 0]);
    expect(l.unlinked).toEqual(["x.md"]);
  });
});
