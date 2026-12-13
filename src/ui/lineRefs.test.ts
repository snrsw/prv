import { describe, expect, test } from "bun:test";
import { buildPathIndex, lineRefTitle, resolvePath, splitLineRefs } from "./lineRefs";

const index = buildPathIndex([
  { path: "src/ui/App.tsx", status: "modified" },
  { path: "src/server.ts", status: "modified" },
  { path: "src/old/gone.ts", status: "deleted" },
  { path: "src/new/name.ts", oldPath: "src/old/name.ts", status: "renamed" },
  { path: "docs/index.md", status: "added" },
  { path: "src/index.md", status: "added" },
]);

describe("resolvePath", () => {
  test("an exact path is on the new side", () => {
    expect(resolvePath(index, "src/ui/App.tsx")).toEqual({ path: "src/ui/App.tsx", side: "new" });
  });

  test("a deleted file and a renamed file's old path are on the old side", () => {
    expect(resolvePath(index, "src/old/gone.ts")).toEqual({ path: "src/old/gone.ts", side: "old" });
    expect(resolvePath(index, "src/old/name.ts")).toEqual({ path: "src/old/name.ts", side: "old" });
    expect(resolvePath(index, "src/new/name.ts")).toEqual({ path: "src/new/name.ts", side: "new" });
  });

  test("a longer path that ends in a diff path matches it", () => {
    expect(resolvePath(index, "/home/me/repo/src/server.ts")?.path).toBe("src/server.ts");
    expect(resolvePath(index, "./src/server.ts")?.path).toBe("src/server.ts");
    expect(resolvePath(index, "b/src/server.ts")?.path).toBe("src/server.ts");
  });

  test("a shorter path matches when only one file fits", () => {
    expect(resolvePath(index, "App.tsx")?.path).toBe("src/ui/App.tsx");
    expect(resolvePath(index, "ui/App.tsx")?.path).toBe("src/ui/App.tsx");
  });

  test("an ambiguous or unknown path matches nothing", () => {
    expect(resolvePath(index, "index.md")).toBeNull();
    expect(resolvePath(index, "src/missing.ts")).toBeNull();
    expect(resolvePath(index, "pp.tsx")).toBeNull();
  });
});

describe("splitLineRefs", () => {
  test("text without locations comes back whole", () => {
    expect(splitLineRefs("nothing to see here", index)).toEqual(["nothing to see here"]);
    expect(splitLineRefs("", index)).toEqual([]);
  });

  test("a path:line becomes a location between the text around it", () => {
    expect(splitLineRefs("See src/server.ts:42 first.", index)).toEqual([
      "See ",
      { path: "src/server.ts", side: "new", line: 42, text: "src/server.ts:42" },
      " first.",
    ]);
  });

  test("a range keeps its end; a column is allowed and ignored", () => {
    expect(splitLineRefs("App.tsx:10-20", index)).toEqual([
      { path: "src/ui/App.tsx", side: "new", line: 10, end: 20, text: "App.tsx:10-20" },
    ]);
    expect(splitLineRefs("App.tsx:10–20", index)[0]).toMatchObject({ line: 10, end: 20 });
    expect(splitLineRefs("App.tsx:10:5", index)).toEqual([
      { path: "src/ui/App.tsx", side: "new", line: 10, text: "App.tsx:10:5" },
    ]);
  });

  test("a range that runs backwards keeps only its start", () => {
    expect(splitLineRefs("App.tsx:20-10", index)[0]).not.toHaveProperty("end");
  });

  test("GitHub's #L form is read too", () => {
    expect(splitLineRefs("src/server.ts#L5-L9", index)).toEqual([
      { path: "src/server.ts", side: "new", line: 5, end: 9, text: "src/server.ts#L5-L9" },
    ]);
  });

  test("a deleted file's location is on the old side", () => {
    expect(splitLineRefs("src/old/gone.ts:3", index)[0]).toMatchObject({
      path: "src/old/gone.ts",
      side: "old",
      line: 3,
    });
  });

  test("several locations in one text, next to Japanese and brackets", () => {
    const parts = splitLineRefs("まず(src/server.ts:1)と App.tsx:2を見る", index);
    expect(parts).toEqual([
      "まず(",
      { path: "src/server.ts", side: "new", line: 1, text: "src/server.ts:1" },
      ")と ",
      { path: "src/ui/App.tsx", side: "new", line: 2, text: "App.tsx:2" },
      "を見る",
    ]);
  });

  test("files not in the diff, line 0, times and URLs stay text", () => {
    for (const text of [
      "src/other.ts:12",
      "src/server.ts:0",
      "at 10:30",
      "https://example.com/src/server.ts:8",
      "xsrc/server.ts:4",
      "src/server.ts:4x",
    ]) {
      expect(splitLineRefs(text, index)).toEqual([text]);
    }
  });

  test("an empty index links nothing", () => {
    expect(splitLineRefs("src/server.ts:1", buildPathIndex([]))).toEqual(["src/server.ts:1"]);
  });
});

describe("buildPathIndex", () => {
  test("a file's own path wins over another file's old path", () => {
    const idx = buildPathIndex([
      { path: "a.ts", oldPath: "b.ts", status: "renamed" },
      { path: "b.ts", status: "added" },
    ]);
    expect(idx.get("b.ts")).toEqual({ path: "b.ts", side: "new" });
  });
});

test("lineRefTitle names the file, the lines and the base side", () => {
  expect(lineRefTitle({ path: "a.ts", side: "new", line: 3 })).toBe("Show a.ts line 3 in the diff");
  expect(lineRefTitle({ path: "a.ts", side: "old", line: 3, end: 5 })).toBe(
    "Show a.ts lines 3–5 (base) in the diff",
  );
});
