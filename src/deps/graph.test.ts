import { describe, expect, test } from "bun:test";
import { extractSpecifiers, resolveSpecifier } from "./graph";

describe("extractSpecifiers", () => {
  test("JS/TS import forms", () => {
    const src = [
      `import a from "./a";`,
      `import { b,`,
      `  c } from './b';`,
      `import type { T } from "./types";`,
      `export * from "./re";`,
      `import "./side.css";`,
      `const r = require("./req");`,
      `const d = await import("./dyn");`,
      `import React from "react";`,
    ].join("\n");
    expect(extractSpecifiers("src/x.ts", src).sort()).toEqual(
      ["./a", "./b", "./types", "./re", "./side.css", "./req", "./dyn", "react"].sort(),
    );
  });

  test("CSS, Python, Go", () => {
    expect(extractSpecifiers("a.css", `@import "./base.css";\n@import url('x.css');`)).toEqual([
      "./base.css",
      "x.css",
    ]);
    expect(
      extractSpecifiers("p/m.py", "from .util import f\nimport os, pkg.sub as s\nfrom .. import z"),
    ).toEqual([".util", "..", "os", "pkg.sub"]);
    expect(
      extractSpecifiers("m.go", `import "fmt"\nimport (\n  "x.io/m/pkg/a"\n  b "x.io/m/pkg/b"\n)`),
    ).toEqual(["fmt", "x.io/m/pkg/a", "x.io/m/pkg/b"]);
  });

  test("unknown languages have none", () => {
    expect(extractSpecifiers("README.md", `import a from "./a"`)).toEqual([]);
  });
});

describe("resolveSpecifier", () => {
  const known = new Set([
    "src/a.ts",
    "src/ui/index.tsx",
    "src/ui/App.tsx",
    "src/styles/_vars.scss",
    "pkg/util.py",
    "pkg/sub/__init__.py",
    "internal/store/db.go",
    "internal/store/db_test.go",
  ]);

  test("relative JS with extension, index and .js→.ts", () => {
    expect(resolveSpecifier("src/ui/App.tsx", "../a", known)).toEqual(["src/a.ts"]);
    expect(resolveSpecifier("src/a.ts", "./ui", known)).toEqual(["src/ui/index.tsx"]);
    expect(resolveSpecifier("src/ui/index.tsx", "./App.js", known)).toEqual(["src/ui/App.tsx"]);
    expect(resolveSpecifier("src/a.ts", "react", known)).toEqual([]);
    expect(resolveSpecifier("src/a.ts", "./missing", known)).toEqual([]);
  });

  test("SCSS partial", () => {
    expect(resolveSpecifier("src/styles/main.scss", "vars", known)).toEqual([
      "src/styles/_vars.scss",
    ]);
    expect(resolveSpecifier("src/styles/main.scss", "~lib/x", known)).toEqual([]);
    expect(resolveSpecifier("src/styles/main.scss", "./vars", known)).toEqual([
      "src/styles/_vars.scss",
    ]);
  });

  test("Python relative and absolute", () => {
    expect(resolveSpecifier("pkg/main.py", ".util", known)).toEqual(["pkg/util.py"]);
    expect(resolveSpecifier("pkg/sub/x.py", "..util", known)).toEqual(["pkg/util.py"]);
    expect(resolveSpecifier("app.py", "pkg.sub", known)).toEqual(["pkg/sub/__init__.py"]);
    expect(resolveSpecifier("app.py", "os", known)).toEqual([]);
  });

  test("Go package directory, skipping tests", () => {
    expect(resolveSpecifier("cmd/main.go", "example.com/m/internal/store", known)).toEqual([
      "internal/store/db.go",
    ]);
    expect(resolveSpecifier("cmd/main.go", "fmt", known)).toEqual([]);
  });
});
