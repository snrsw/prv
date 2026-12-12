---
type: UiNotation
title: File list views
description: The sidebar's Tree, Deps, and Graph views, and the markers on Deps rows and Graph nodes.
resource: https://github.com/snrsw/prv/blob/main/src/ui/components/FileTree.tsx
tags: [ui, file-list]
generated: { by: claude-code/claude-opus-5-5, at: 2026-12-12T13:00:00Z }
---

# Views

The **Tree / Deps / Graph** switch beside the filter picks how the sidebar shows changed files. The choice is kept in the browser.

| View  | Arrangement                                                                                                  |
| ----- | ------------------------------------------------------------------------------------------------------------ |
| Tree  | By directory. Single-child directories share one row.                                                        |
| Deps  | By import. Each changed file sits under the changed files that import it, with its directory after the name. |
| Graph | By import, drawn as boxes and arrows. Files that import sit above the files they import.                     |

The filter applies to all three. In Deps and Graph, a filtered-out file breaks the links through it.

# Graph nodes

A file's row is the longest chain of imports above it, so every arrow points down. Within a row, files follow the order of the files above them, and tests come last. A row wider than the sidebar wraps onto a second line.

| Notation                  | Meaning                                                                       |
| ------------------------- | ----------------------------------------------------------------------------- |
| arrow `A → B`             | `A` imports `B`                                                               |
| dashed arrow, pointing up | The import closes a cycle                                                     |
| blue outline, filled      | The active file                                                               |
| blue arrows               | Imports to and from the focused file: the hovered one, or else the active one |
| light-blue node           | Directly imports, or is imported by, the focused file                         |
| faded node or arrow       | Not connected to the focused file                                             |
| grey name                 | The file is marked Viewed                                                     |
| blue dot `{n}`            | Open comment threads in the file; `9+` above nine                             |

Hover a node for its full path; click it (or press Enter) to open the file. Files without links are listed under **Unlinked** below the graph.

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
