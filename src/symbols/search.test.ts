import { describe, expect, test } from "bun:test";
import { $ } from "bun";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { mkTempRepo } from "../../tests/support";
import { classify, definitionMatcher, findSymbol, parseGrep } from "./search";

describe("definitionMatcher", () => {
  const defs: [string, string, string][] = [
    ["a.ts", "foo", "export function foo(a: number) {"],
    ["a.ts", "foo", "export async function foo<T>(a: T): Promise<T> {"],
    ["a.ts", "Foo", "export class Foo extends Bar {"],
    ["a.ts", "Foo", "export type Foo = { a: 1 };"],
    ["a.ts", "Foo", "interface Foo {"],
    ["a.ts", "foo", "const foo = 1;"],
    ["a.ts", "foo", "  let foo: string | null = null;"],
    ["a.ts", "foo", "  foo(a, b) {"],
    ["a.ts", "foo", "  private async foo(a: string): Promise<void> {"],
    ["a.ts", "foo", "  foo: (a) => a + 1,"],
    ["a.ts", "foo", "export const foo = async (a: string) => {"],
    ["a.ts", "Foo", "export enum Foo {"],
    ["a.py", "foo", "def foo(self, a):"],
    ["a.py", "foo", "    async def foo():"],
    ["a.py", "Foo", "class Foo(Base):"],
    ["a.py", "FOO", "FOO = 3"],
    ["a.go", "Foo", "func Foo(a int) error {"],
    ["a.go", "Foo", "func (s *Server) Foo() {"],
    ["a.go", "Foo", "type Foo struct {"],
    ["a.go", "foo", "var foo = 3"],
    ["a.rs", "foo", "pub fn foo(a: u8) -> u8 {"],
    ["a.rs", "Foo", "pub struct Foo {"],
    ["A.java", "foo", "  public static int foo(int a) {"],
    ["a.rb", "foo", "  def foo"],
  ];
  for (const [path, name, text] of defs) {
    test(`definition: ${path} ${text.trim()}`, () => {
      expect(definitionMatcher(name)(path, text)).toBe(true);
    });
  }

  const refs: [string, string, string][] = [
    ["a.ts", "foo", "  return foo(a);"],
    ["a.ts", "foo", "const x = foo(1);"],
    ["a.ts", "foo", 'import { foo } from "./a";'],
    ["a.ts", "foo", "  if (foo(a)) {"],
    ["a.ts", "foo", "obj.foo = 3;"],
    ["a.ts", "foo", "foo === bar"],
    ["a.py", "foo", "    x = foo(1)"],
    ["a.py", "foo", "from a import foo"],
    ["a.go", "Foo", "\treturn s.Foo()"],
    ["A.java", "foo", "    return foo(a);"],
    ["a.c", "foo", "  x = foo(a);"],
  ];
  for (const [path, name, text] of refs) {
    test(`reference: ${path} ${text.trim()}`, () => {
      expect(definitionMatcher(name)(path, text)).toBe(false);
    });
  }

  test("a name with $ is matched literally", () => {
    expect(definitionMatcher("$el")("a.js", "const $el = document.body;")).toBe(true);
    expect(definitionMatcher("$el")("a.js", "const xel = 1;")).toBe(false);
  });
});

describe("parseGrep", () => {
  test("splits NUL-separated fields and strips the ref prefix", () => {
    const out = "HEAD:src/a.ts\x0012\x00const a = 1;\nHEAD:b.ts\x003\x00a:b:c\n";
    expect(parseGrep(out, "HEAD:")).toEqual({
      hits: [
        { path: "src/a.ts", line: 12, text: "const a = 1;" },
        { path: "b.ts", line: 3, text: "a:b:c" },
      ],
      truncated: false,
    });
  });

  test("stops at the limit and says so", () => {
    const out = "a\x001\x00x\na\x002\x00x\na\x003\x00x\n";
    const r = parseGrep(out, "", 2);
    expect(r.hits).toHaveLength(2);
    expect(r.truncated).toBe(true);
  });
});

test("classify splits definitions from references", () => {
  const r = classify("foo", [
    { path: "a.ts", line: 1, text: "export function foo() {}" },
    { path: "b.ts", line: 2, text: "foo();" },
  ]);
  expect(r.definitions.map((h) => h.path)).toEqual(["a.ts"]);
  expect(r.references.map((h) => h.path)).toEqual(["b.ts"]);
});

describe("findSymbol", () => {
  async function repo() {
    const dir = await mkTempRepo("prv-symbol-");
    mkdirSync(join(dir, "src"));
    writeFileSync(join(dir, "src/a.ts"), "export function helper() {\n  return 1;\n}\n");
    writeFileSync(join(dir, "src/b.ts"), 'import { helper } from "./a";\nhelper();\n');
    await $`git -C ${dir} add -A`.quiet();
    await $`git -C ${dir} commit -q -m init`.quiet();
    return dir;
  }

  test("working tree: finds tracked and untracked files", async () => {
    const dir = await repo();
    writeFileSync(join(dir, "src/c.ts"), "helper(2);\n");
    const r = await findSymbol(
      { kind: "git", cwd: dir, leftRef: "HEAD", right: { kind: "worktree" } },
      "helper",
      "new",
    );
    expect(r.definitions).toEqual([
      { path: "src/a.ts", line: 1, text: "export function helper() {" },
    ]);
    expect(r.references.map((h) => `${h.path}:${h.line}`).sort()).toEqual([
      "src/b.ts:1",
      "src/b.ts:2",
      "src/c.ts:1",
    ]);
  });

  test("a ref is read from git, and the old side from the left ref", async () => {
    const dir = await repo();
    writeFileSync(join(dir, "src/a.ts"), "\n\nexport function helper() {}\n");
    await $`git -C ${dir} commit -aq -m move`.quiet();
    const mode = {
      kind: "git",
      cwd: dir,
      leftRef: "HEAD~1",
      right: { kind: "ref", ref: "HEAD" },
    } as const;
    expect((await findSymbol(mode, "helper", "new")).definitions[0]?.line).toBe(3);
    expect((await findSymbol(mode, "helper", "old")).definitions[0]?.line).toBe(1);
  });

  test("whole words only", async () => {
    const dir = await repo();
    const r = await findSymbol(
      { kind: "git", cwd: dir, leftRef: "HEAD", right: { kind: "worktree" } },
      "help",
      "new",
    );
    expect(r.definitions).toEqual([]);
    expect(r.references).toEqual([]);
  });

  test("refuses a name that is not an identifier", async () => {
    const dir = await repo();
    const mode = { kind: "git", cwd: dir, leftRef: "HEAD", right: { kind: "worktree" } } as const;
    await expect(findSymbol(mode, "--output=x", "new")).rejects.toThrow("invalid symbol name");
  });
});
