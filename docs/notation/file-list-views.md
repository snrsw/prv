---
type: UiNotation
title: File list views
description: The sidebar's Tree and Deps views, and the markers on Deps rows.
resource: https://github.com/snrsw/prv/blob/main/src/ui/components/FileTree.tsx
tags: [ui, file-list]
generated: { by: claude-code/claude-opus-5-5, at: 2026-12-12T00:00:00Z }
---

# Views

The **Tree / Deps** switch beside the filter picks how the sidebar lists changed files. The choice is kept in the browser.

| View | Arrangement                                                                                                  |
| ---- | ------------------------------------------------------------------------------------------------------------ |
| Tree | By directory. Single-child directories share one row.                                                        |
| Deps | By import. Each changed file sits under the changed files that import it, with its directory after the name. |

The filter applies to both. In Deps, a filtered-out file breaks the links through it.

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
