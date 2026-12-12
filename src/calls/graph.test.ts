import { describe, expect, test } from "bun:test";
import type { FileDiff } from "../diff/types";
import { buildCallGraph, changedLines, codeOnly, findFunctions, topLevel } from "./graph";

const names = (path: string, src: string) =>
  findFunctions(path, src).map((f) => `${f.name}:${f.line}-${f.end}`);

describe("findFunctions", () => {
  test("TypeScript declarations, arrows, hooks and methods, with their extent", () => {
    const src = [
      "export function a(x: number) {", // 1
      "  return x;", // 2
      "}", // 3
      "const b = (x) => x + 1;", // 4
      "export const c = useCallback(", // 5
      "  () => a(1),", // 6
      "  [],", // 7
      ");", // 8
      "class K {", // 9
      "  async m(x: string): Promise<void> {", // 10
      "    if (x) {", // 11
      "    }", // 12
      "  }", // 13
      "}", // 14
    ].join("\n");
    expect(names("a.ts", src)).toEqual(["a:1-3", "b:4-4", "c:5-8", "m:10-13"]);
  });

  test("Python by indentation, Go and Rust by braces", () => {
    expect(names("a.py", "def f():\n    return 1\n\ndef g():\n    pass\n")).toEqual([
      "f:1-2",
      "g:4-5",
    ]);
    expect(names("a.go", "func (s *S) F() {\n\treturn\n}\n")).toEqual(["F:1-3"]);
    expect(names("a.rs", "pub fn f() -> u8 {\n    1\n}\n")).toEqual(["f:1-3"]);
  });

  test("a later top-level declaration cuts off a miscounted one", () => {
    const src = ["function a() {", "  const re = /[{(]/;", "}", "function b() {", "}"].join("\n");
    expect(names("a.ts", src)).toEqual(["a:1-3", "b:4-5"]);
  });

  test("files it can't read have none", () => {
    expect(findFunctions("a.md", "function a() {}")).toEqual([]);
  });
});

test("topLevel drops closures inside functions", () => {
  const fns = findFunctions(
    "a.ts",
    ["function outer() {", "  const inner = () => 1;", "  return inner();", "}"].join("\n"),
  );
  expect(topLevel(fns).map((f) => f.name)).toEqual(["outer"]);
});

test("codeOnly blanks strings and comments", () => {
  expect(codeOnly('f("g()"); // h()')).toBe('f(""); ');
  expect(codeOnly(" * see g()")).toBe("");
});

test("changedLines marks added lines and where lines were removed", () => {
  const file = {
    hunks: [{ newStart: 10, lines: [" a", "-b", "+c", " d", "+e"] }],
  } as unknown as FileDiff;
  expect([...changedLines(file)].sort((a, b) => a - b)).toEqual([11, 13]);
});

describe("buildCallGraph", () => {
  const diff = (path: string, lines: number[]): FileDiff =>
    ({
      path,
      status: "modified",
      binary: false,
      raw: "",
      hunks: lines.map((n) => ({
        newStart: n,
        oldStart: n,
        newLines: 1,
        oldLines: 1,
        header: "",
        lines: ["+x"],
      })),
    }) as FileDiff;

  const a = [
    'import { util } from "./b";', // 1
    "export function main() {", // 2
    "  return helper() + util();", // 3
    "}", // 4
    "function helper() {", // 5
    '  return "main()".length;', // 6
    "}", // 7
    "function untouched() {", // 8
    "  return helper();", // 9
    "}", // 10
  ].join("\n");
  const b = ["export function util() {", "  return obj.main();", "}"].join("\n");

  test("changed functions are nodes; references among them are edges", () => {
    const g = buildCallGraph([
      { file: diff("src/a.ts", [3, 6]), content: a },
      { file: diff("src/b.ts", [2]), content: b },
    ]);
    expect(g.nodes.map((n) => n.id)).toEqual(["src/a.ts:2", "src/a.ts:5", "src/b.ts:1"]);
    expect(g.edges).toEqual([
      { from: "src/a.ts:2", to: "src/a.ts:5" },
      { from: "src/a.ts:2", to: "src/b.ts:1" },
    ]);
  });

  test("a name in another file links only when that file is imported", () => {
    const c = ["export function other() {", "  return util();", "}"].join("\n");
    const g = buildCallGraph([
      { file: diff("src/b.ts", [2]), content: b },
      { file: diff("src/c.ts", [2]), content: c },
    ]);
    expect(g.edges).toEqual([]);
  });
});
