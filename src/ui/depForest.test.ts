import { describe, expect, test } from "bun:test";
import { buildDepForest, type DepNode } from "./depForest";

/** Compact rendering: one line per row, indented, with repeat/cycle marks. */
function render(nodes: DepNode[], depth = 0): string[] {
  return nodes.flatMap((n) => [
    "  ".repeat(depth) + n.path + (n.repeat ? " (repeat)" : "") + (n.cycle ? " (cycle)" : ""),
    ...render(n.children, depth + 1),
  ]);
}

describe("buildDepForest", () => {
  test("roots are files nothing imports; dependencies nest under them", () => {
    const f = buildDepForest(["app.ts", "util.ts", "api.ts", "README.md"], {
      "app.ts": ["api.ts", "util.ts"],
      "api.ts": ["util.ts"],
    });
    expect(render(f.roots)).toEqual(["app.ts", "  api.ts", "    util.ts", "  util.ts (repeat)"]);
    expect(f.unlinked).toEqual(["README.md"]);
  });

  test("a pure cycle still appears, marked where it closes", () => {
    const f = buildDepForest(["a.ts", "b.ts"], { "a.ts": ["b.ts"], "b.ts": ["a.ts"] });
    expect(render(f.roots)).toEqual(["a.ts", "  b.ts", "    a.ts (cycle)"]);
    expect(f.unlinked).toEqual([]);
  });

  test("edges to unlisted files are dropped, so filtered-out files unlink", () => {
    const f = buildDepForest(["app.ts", "util.ts"], {
      "app.ts": ["api.ts"],
      "api.ts": ["util.ts"],
    });
    expect(f.roots).toEqual([]);
    expect(f.unlinked).toEqual(["app.ts", "util.ts"]);
  });

  test("test roots come after code roots", () => {
    const f = buildDepForest(["a.test.ts", "a.ts", "main.ts"], {
      "a.test.ts": ["a.ts"],
      "main.ts": ["a.ts"],
    });
    expect(render(f.roots)).toEqual(["main.ts", "  a.ts", "a.test.ts", "  a.ts (repeat)"]);
  });

  test("several roots sort by path", () => {
    const f = buildDepForest(["z.ts", "a.ts", "lib.ts"], {
      "z.ts": ["lib.ts"],
      "a.ts": ["lib.ts"],
    });
    expect(render(f.roots)).toEqual(["a.ts", "  lib.ts", "z.ts", "  lib.ts (repeat)"]);
  });
});
