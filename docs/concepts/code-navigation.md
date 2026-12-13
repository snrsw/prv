---
type: Feature
title: Code navigation
description: Click a name in the code to jump to its definition, or a code location in agent text to jump to that line; definitions and references list in the side pane's Symbol tab.
resource: https://github.com/snrsw/prv/blob/main/src/symbols/search.ts
tags: [navigation, ui]
generated: { by: claude-code/claude-opus-5-5, at: 2026-12-13T14:40:00Z }
---

# Definition

Clicking a name in the Diff or File view looks it up. prv then jumps to the name's definition and opens the side pane's **Symbol** tab. The tab lists the name's definitions and references, grouped by file. Its other tabs are the [Overview](/concepts/change-description.md) and [Diff chat](/concepts/diff-chat.md). The Symbol tab appears after the first lookup.

A double-click still selects a word. Only a single click looks a name up, so prv waits briefly for a possible second click. Keywords, strings, comments, and numbers are not looked up. Declared and called names underline on hover.

# Which side is searched

A name clicked on a deleted line (or in the left column of a split diff) is searched on the base side. Any other name is searched on the compare side. The [diff mode](/concepts/diff-mode.md) decides what each side is:

| Side         | Searched                                                  |
| ------------ | --------------------------------------------------------- |
| a git ref    | the ref's tracked files, read from git without a checkout |
| working tree | tracked files and untracked files that are not ignored    |
| files mode   | the shown paths only                                      |

A lookup on the base side shows a `base` badge next to the name.

# Definitions and references

The search is search-based, like GitHub's code navigation for most languages. A whole-word `git grep` finds every line that has the name. A line counts as a definition when its shape declares the name, for example `function foo`, `class Foo`, `const foo =`, a method `foo(a) {`, `def foo`, or `func Foo`. Every other line is a reference. There is no type information, so a name declared in several places lists every declaration.

Each definition shows several lines: the declaration and what follows it, up to 8 lines. It stops at the line that closes the declaration at its own indent, at a blank line, or at the next statement at the same level. References show one line each. In the Symbol tab, a line too long for the pane ends in `…` and shows in full on hover.

Results stop after 500 lines. The tab then says it shows the first matches only.

# Where a click jumps

Definitions are ranked. Those in the clicked file come first, starting with the nearest one at or above the click. Definitions in changed files come next, and then the rest. A click jumps when the best definition is in the clicked file, or when there is only one definition. A click on the definition itself does not jump. With several candidates in other files, you choose one in the Symbol tab.

A jump to a changed file scrolls its card to the line and flashes the line. The card expands when it is collapsed. When the diff leaves the line out, the card switches to the File view. A definition in a file that is not in the diff opens as a short code preview in the Symbol tab instead.

Clicking a row in the Symbol tab follows the same rule. A row in a changed file jumps to it, and any other row opens or closes its preview.

# Locations in agent text

**A code location in the [Overview](/concepts/change-description.md) or in an agent reply is a link to that line of the diff.** Agent replies include the [Diff chat](/concepts/diff-chat.md) and replies in [comment threads](/concepts/comment-thread.md). The prompts for Generate, the diff chat and Send now ask the agent to write locations this way.

| Written as                   | Jumps to                        |
| ---------------------------- | ------------------------------- |
| `path:line`                  | that line                       |
| `path:start-end`             | the first line of the range     |
| `path:line:column`           | that line                       |
| `path#Lline`, `#Lstart-Lend` | that line, or the range's first |

- **Only a path that names a file in the current diff becomes a link.** Anything else, such as a file outside the diff, a time like `10:30`, or text inside a code block, stays plain text.
- A path may be written longer or shorter than the diff names it: an absolute path, `./src/a.ts`, or just `a.ts`. A shorter path links only when exactly one file in the diff fits it.
- Line numbers are in the new version of the file. A deleted file, or a renamed file's old path, uses the old version's line numbers.
- A link is underlined with dots, and its tooltip names the file and lines.

The jump works like a jump to a definition in a changed file (see Where a click jumps). In the compact layout the side pane closes, so the line is in view.

# Speed

A lookup is one `git grep` call, typically about 10 ms on a mid-sized repository. The click is read from the caret under the pointer, so the code needs no extra markup for each token. The server reuses an answer for 10 seconds. The browser keeps answers until the diff is refreshed.
