---
type: UiNotation
title: File list views
description: The sidebar's Tree, Deps, and Calls views, the Graph / Tree switch of Deps and Calls, and the markers on their rows and nodes.
resource: https://github.com/snrsw/prv/blob/main/src/ui/components/FileTree.tsx
tags: [ui, file-list]
generated: { by: claude-code/claude-opus-5-5, at: 2026-12-13T00:00:00Z }
---

# Views

The **Tree / Deps / Calls** switch beside the filter picks how the sidebar shows the change. Deps and Calls each have a **Graph / Tree** switch at their top: Graph draws boxes and arrows, Tree nests each item under the items that link to it. Each choice is kept in the browser; Deps opens as a tree and Calls as a graph until changed. A choice of the former separate Graph view opens as Deps in Graph mode.

| View  | Graph                                                                                                       | Tree                                                                                       |
| ----- | ----------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| Tree  | —                                                                                                           | By directory. Single-child directories share one row.                                      |
| Deps  | Changed files as boxes; files that import sit above the files they import ([Graph nodes](#graph-nodes))     | Each changed file under the changed files that import it ([Deps rows](#deps-rows))         |
| Calls | Changed functions as boxes inside one box per file; callers sit above callees ([Calls nodes](#calls-nodes)) | Each changed function under the changed functions that call it ([Calls tree](#calls-tree)) |

The filter applies to all three; Calls keeps the functions in the files it keeps. In Deps and Calls, a filtered-out file breaks the links through it.

# Graph nodes

A file's row is the longest chain of imports above it, so every arrow points down. Within a row, files follow the order of the files above them, and tests come last. A row wider than the sidebar wraps onto a second line.

| Notation                       | Meaning                                                                                                                                                                                                                                                                             |
| ------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| arrow `A → B`                  | `A` imports `B`                                                                                                                                                                                                                                                                     |
| dashed arrow, pointing up      | The import closes a cycle                                                                                                                                                                                                                                                           |
| blue outline, filled           | The active file                                                                                                                                                                                                                                                                     |
| blue arrows                    | The import chain through the focused file (the hovered one, or else the active one): every file that leads to it by imports, `A → B → focus`, and every file it leads to, `focus → C → D`. Thick and solid for an import to or from the focused file; thin and dashed further along |
| light-blue node, solid outline | Imports, or is imported by, the focused file directly                                                                                                                                                                                                                               |
| dashed blue outline            | On the chain, but not directly linked to the focused file                                                                                                                                                                                                                           |
| faded node or arrow            | Not on that chain                                                                                                                                                                                                                                                                   |
| grey name                      | The file is marked Viewed                                                                                                                                                                                                                                                           |
| blue dot `{n}`                 | Open comment threads in the file; `9+` above nine                                                                                                                                                                                                                                   |

Hover a node for its full path; click it (or press Enter) to open the file. Files without links are listed under **Unlinked** below the graph.

# Calls nodes

Each changed function is a box, grouped into a dashed box per file with the file name on top. A file sits above the files its functions call into, in rows by the longest such chain, as files do in the Deps graph; files whose calls stay inside them come in the last row. Inside a file, callers come before the functions they call, then line order.

| Notation                         | Meaning                                                                                                                                                                                                                                                                                                                                                                                            |
| -------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| grey arrow `A → B` between files | A function in `A` refers to one in `B`; one arrow per pair of files, routed through the gaps from the bottom of `A` to the top of `B`                                                                                                                                                                                                                                                              |
| curved grey arrow over the boxes | The reference goes to a file in the same row or above: it closes a cycle                                                                                                                                                                                                                                                                                                                           |
| blue file box                    | The active file                                                                                                                                                                                                                                                                                                                                                                                    |
| blue arrows, blue boxes          | The call chain through the hovered function: its callers, their callers, and so on up, and its callees, theirs, and so on down, including calls inside a file; shown only on hover. A direct caller or callee is light blue with a solid outline and a thick arrow; the rest of the chain has a dashed outline and a thin dashed arrow. Arcs inside a file bulge out by their length, so they nest |
| blue file arrows                 | The chain of file arrows through the hovered file box, both ways; thin and dashed past the files next to it                                                                                                                                                                                                                                                                                        |
| faded box or arrow               | Not on the hovered chain                                                                                                                                                                                                                                                                                                                                                                           |

Hover a function for `name — path:line`; click it (or press Enter) to jump to it. Click a file name to open the file. Files whose changed functions call, and are called by, no other changed function are not drawn: their functions are listed under **Unlinked**, with their file name.

## Calls tree

Calls in Tree mode is an indented call tree. It follows the [Deps rows](#deps-rows) rules, over functions instead of files: roots are changed functions no other changed function refers to, and under each row come the changed functions it refers to, one level deeper, so a row's indent is its depth in the call chain. Rows sort by file (test files last), then line.

| Notation                   | Meaning                                                                 |
| -------------------------- | ----------------------------------------------------------------------- |
| `name file:line`           | A changed function, then its file's name and the line it is declared on |
| `▾` / `▸`                  | Collapse or expand the functions it refers to                           |
| grey row, `↑`              | Already listed above with the functions it refers to                    |
| grey row, `⟲`              | Refers back to a function above it in the chain (a cycle)               |
| blue bar at the row's left | The function is in the active file                                      |

Click a row to jump to the function. Functions with no reference to or from another changed function are listed under **Unlinked**.

A function is changed when a line the diff added or removed falls inside it. Only top-level functions and class methods are boxes: a closure or callback inside a function belongs to that function. `A` refers to `B` when `B`'s name appears in `A`'s body, outside comments and strings, and not as a property (`x.B`; `this.B` and `self.B` count). A name resolves to a function in the same file first, then to one in a file that `A`'s file imports (see the import table below). Functions are read from the new side; deleted files have none.

| Language                        | Recognised as a function                                                                  |
| ------------------------------- | ----------------------------------------------------------------------------------------- |
| JS / TS                         | `function f`, `const f = (…) =>`, `const f = function`, `useCallback(` / `memo(`, methods |
| Python                          | `def f`; the body is the indented block                                                   |
| Go, Rust                        | `func f`, `func (r T) f`, `fn f`                                                          |
| Java, Kotlin, Swift, C#, C, C++ | `fun f`, `func f`, and `Type f(…) {` methods                                              |

Bodies are found by matching brackets, or by indentation in Python. This is search-based: there is no type information, so two functions with one name in a file resolve to the first.

# Deps rows

Roots are changed files that no other changed file imports. Code roots come before test roots, and each group sorts by path. Under a root, the changed files it imports follow, one level deeper.

| Notation          | Meaning                                                                  |
| ----------------- | ------------------------------------------------------------------------ |
| chevron on a file | The file imports other changed files; click the chevron to collapse them |
| `↑`, dimmed name  | The file is already listed above with its imports; this row has none     |
| `⟲`, dimmed name  | The file imports one of the rows above it (an import cycle)              |
| **Unlinked**      | Files with no import to or from another changed file                     |

Clicking any row, including a dimmed one, jumps to the file. Only the full row is highlighted while the file is active.

# What counts as an import

Imports are read from the new side of each file, or the old side for a deleted file. Only imports between changed files count.

| Language   | Recognised                                                                                                                                                     |
| ---------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| JS / TS    | `import … from`, `export … from`, `import "x"`, `require("x")`, `import("x")`; relative paths only. `./a.js` also finds `a.ts`; a directory finds its `index`. |
| HTML       | Relative `src=` and `href=`                                                                                                                                    |
| CSS / SCSS | `@import`, `@use`, `@forward`; a bare name is relative, and `_name.scss` partials resolve                                                                      |
| Python     | `from .x import`, `import a.b`; an absolute module matches a changed file whose path ends with it                                                              |
| Go         | Import paths ending with a changed file's directory; `_test.go` files are not targets                                                                          |

Path aliases (for example `@/` from `tsconfig.json`) are not resolved.

Status icons and diffstat squares on each row are in [File status](/notation/file-status.md).
