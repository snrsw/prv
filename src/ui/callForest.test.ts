import { describe, expect, test } from "bun:test";
import type { DepNode } from "./depForest";
import { buildCallForest } from "./callForest";

const fn = (path: string, name: string, line: number) => ({
  id: `${path}:${line}`,
  path,
  name,
  line,
});

/** The forest as indented lines: two spaces per depth, `↑` for a repeat, `⟲` for a cycle. */
function lines(nodes: DepNode[], depth = 0): string[] {
  return nodes.flatMap((n) => [
    "  ".repeat(depth) + n.path + (n.repeat ? " ↑" : n.cycle ? " ⟲" : ""),
    ...lines(n.children, depth + 1),
  ]);
}

describe("buildCallForest", () => {
  test("roots are uncalled functions; callees nest by call depth, ordered by file then line", () => {
    const forest = buildCallForest({
      nodes: [
        fn("b.ts", "util", 2),
        fn("a.ts", "main", 1),
        fn("a.ts", "helper", 10),
        fn("a.ts", "parse", 9),
        fn("a.test.ts", "check", 1),
        fn("c.ts", "alone", 1),
      ],
      edges: [
        { from: "a.ts:1", to: "a.ts:10" },
        { from: "a.ts:1", to: "a.ts:9" },
        { from: "a.ts:10", to: "b.ts:2" },
        { from: "a.ts:9", to: "b.ts:2" },
        { from: "a.test.ts:1", to: "a.ts:1" },
      ],
    });
    expect(lines(forest.roots)).toEqual([
      "a.test.ts:1",
      "  a.ts:1",
      "    a.ts:9",
      "      b.ts:2",
      "    a.ts:10",
      "      b.ts:2 ↑",
    ]);
    expect(forest.unlinked).toEqual(["c.ts:1"]);
  });

  test("a call back up the chain is marked as a cycle, and recursion is ignored", () => {
    const forest = buildCallForest({
      nodes: [fn("a.ts", "f", 1), fn("a.ts", "g", 5), fn("a.ts", "h", 9)],
      edges: [
        { from: "a.ts:9", to: "a.ts:1" },
        { from: "a.ts:1", to: "a.ts:5" },
        { from: "a.ts:5", to: "a.ts:1" },
        { from: "a.ts:5", to: "a.ts:5" },
      ],
    });
    expect(lines(forest.roots)).toEqual(["a.ts:9", "  a.ts:1", "    a.ts:5", "      a.ts:1 ⟲"]);
  });
});
