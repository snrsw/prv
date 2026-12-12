import { describe, expect, test } from "bun:test";
import { parseFileView, parseLinkMode } from "./fileView";

describe("parseFileView", () => {
  test("keeps tree, deps, and calls; the old graph view is deps; anything else is tree", () => {
    expect(parseFileView("tree")).toBe("tree");
    expect(parseFileView("deps")).toBe("deps");
    expect(parseFileView("calls")).toBe("calls");
    expect(parseFileView("graph")).toBe("deps");
    expect(parseFileView(null)).toBe("tree");
    expect(parseFileView("nope")).toBe("tree");
  });
});

describe("parseLinkMode", () => {
  test("a stored mode wins", () => {
    expect(parseLinkMode("deps", "graph", "deps")).toBe("graph");
    expect(parseLinkMode("calls", "tree", "calls")).toBe("tree");
  });

  test("with none stored, deps is a tree and calls a graph", () => {
    expect(parseLinkMode("deps", null, null)).toBe("tree");
    expect(parseLinkMode("calls", null, null)).toBe("graph");
  });

  test("an old stored graph view opens deps as its graph", () => {
    expect(parseLinkMode("deps", null, "graph")).toBe("graph");
    expect(parseLinkMode("calls", null, "graph")).toBe("graph");
  });
});
