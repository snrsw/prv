import { describe, expect, test } from "bun:test";
import type { SymbolHit } from "../shared/symbols";
import { wordAt } from "./symbolClick";
import { definitionSnippetEnd, groupByFile, jumpTarget, rankDefinitions } from "./symbolNav";

const hit = (path: string, line: number): SymbolHit => ({ path, line, text: "" });
const keys = (hits: SymbolHit[]) => hits.map((h) => `${h.path}:${h.line}`);

describe("wordAt", () => {
  test("expands to the identifier around the offset", () => {
    expect(wordAt("  return fooBar(x);", 11)).toBe("fooBar");
    expect(wordAt("fooBar", 0)).toBe("fooBar");
    expect(wordAt("fooBar", 6)).toBe("fooBar");
    expect(wordAt("a.$el.b", 3)).toBe("$el");
  });

  test("is null off a name, or on a number", () => {
    expect(wordAt("a + b", 2)).toBeNull();
    expect(wordAt("x = 123;", 5)).toBeNull();
    expect(wordAt("", 0)).toBeNull();
  });
});

describe("rankDefinitions", () => {
  const origin = { path: "src/a.ts", line: 50 };
  const changed = new Set(["src/a.ts", "src/b.ts"]);

  test("the clicked file first, nearest at-or-above the click, then changed files, then the rest", () => {
    const ranked = rankDefinitions(
      [
        hit("lib/z.ts", 1),
        hit("src/b.ts", 9),
        hit("src/a.ts", 80),
        hit("src/a.ts", 10),
        hit("src/a.ts", 40),
      ],
      origin,
      changed,
    );
    expect(keys(ranked)).toEqual([
      "src/a.ts:40",
      "src/a.ts:10",
      "src/a.ts:80",
      "src/b.ts:9",
      "lib/z.ts:1",
    ]);
  });
});

describe("jumpTarget", () => {
  const origin = { path: "src/a.ts", line: 50 };

  test("jumps to a definition in the clicked file", () => {
    expect(jumpTarget([hit("src/a.ts", 10), hit("src/b.ts", 1)], origin)).toEqual(
      hit("src/a.ts", 10),
    );
  });

  test("jumps to the only definition elsewhere", () => {
    expect(jumpTarget([hit("src/b.ts", 1)], origin)).toEqual(hit("src/b.ts", 1));
  });

  test("leaves several candidates elsewhere to the reader", () => {
    expect(jumpTarget([hit("src/b.ts", 1), hit("src/c.ts", 1)], origin)).toBeNull();
  });

  test("stays put on the definition itself, and with none", () => {
    expect(jumpTarget([hit("src/a.ts", 50)], origin)).toBeNull();
    expect(jumpTarget([], origin)).toBeNull();
  });
});

describe("definitionSnippetEnd", () => {
  test("a block ends at its closer", () => {
    const lines = ["export function f(", "  a: number,", ") {", "  return a;", "}", "f(1);"];
    expect(definitionSnippetEnd(lines, 1)).toBe(3);
    const body = ["function f() {", "  return 1;", "}", "f();"];
    expect(definitionSnippetEnd(body, 1)).toBe(3);
  });

  test("a one-line declaration is one line", () => {
    expect(definitionSnippetEnd(["const a = 1;", "const b = 2;"], 1)).toBe(1);
  });

  test("an indented body ends at the next statement at its level (Python)", () => {
    expect(definitionSnippetEnd(["def f():", "    return 1", "def g():"], 1)).toBe(2);
  });

  test("stops at a blank line and after max lines", () => {
    expect(definitionSnippetEnd(["class A {", "  x = 1;", "", "  y = 2;"], 1)).toBe(2);
    const long = ["{", ...Array.from({ length: 20 }, () => "  x;"), "}"];
    expect(definitionSnippetEnd(long, 1, 8)).toBe(8);
  });
});

test("groupByFile puts the clicked file, then changed files, first", () => {
  const groups = groupByFile(
    [hit("lib/a.ts", 1), hit("src/b.ts", 2), hit("src/a.ts", 3), hit("src/b.ts", 4)],
    { path: "src/a.ts", line: 1 },
    new Set(["src/a.ts", "src/b.ts"]),
  );
  expect(groups.map((g) => [g.path, g.hits.length])).toEqual([
    ["src/a.ts", 1],
    ["src/b.ts", 2],
    ["lib/a.ts", 1],
  ]);
});
