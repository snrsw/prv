# Update Log

## 2026-12-13

- **Update**: [Code navigation](/concepts/code-navigation.md) — a code location such as `src/app.ts:42` in the Overview or an agent reply links to that line of the diff; Generate and the chat prompts ask for locations in that form.

- **Update**: [Change description](/concepts/change-description.md) — the default Generate prompt groups What changes by meaning (feature, fix, refactor, tests, docs) rather than by file.

- **Update**: [File list views](/notation/file-list-views.md) — on a hovered chain, direct links are solid and thick, indirect ones dashed and thin; same-file call arcs nest by length.

- **Update**: [File list views](/notation/file-list-views.md) — hovering a node in the Deps or Calls graph lights its whole chain, upstream and downstream, not only its direct links.

- **Update**: [File list views](/notation/file-list-views.md) — the Graph view joins Deps: Deps and Calls each have a Graph / Tree switch, and the top switch is Tree / Deps / Calls.

- **Update**: [File list views](/notation/file-list-views.md) — the Calls view adds a Tree mode: each changed function nested under the functions that call it, by call depth.

- **Update**: [File list views](/notation/file-list-views.md) — the Calls view draws one arrow per pair of files, routed through the gaps; a function's own calls show on hover.

- **Update**: [File list views](/notation/file-list-views.md) — the Calls view groups functions into one box per file; a file's name opens the file.

- **Update**: [File list views](/notation/file-list-views.md) adds the Calls view: the changed functions as a call graph, callers above callees; a box jumps to its function (#110).

- **Update**: [Code navigation](/concepts/code-navigation.md) — definitions show as multi-line snippets, and long lines in the Symbol tab end in `…`.

- **Creation**: Added [Code navigation](/concepts/code-navigation.md) — click a name to jump to its definition; the side pane's Symbol tab lists definitions and references (#108).

## 2026-12-12

- **Update**: [File list views](/notation/file-list-views.md) — selecting or hovering a Graph node highlights the files it imports and those importing it, and fades the rest.

- **Update**: [File list views](/notation/file-list-views.md) adds the Graph view: changed files as boxes, importers above what they import (#104).

- **Creation**: Added [File list views](/notation/file-list-views.md) — the sidebar's Deps view lists changed files by import instead of by directory (#104).

- **Update**: [Change description](/concepts/change-description.md) — the one-line Overview card above the diff is gone; the side-pane icon and `o` open the Overview tab.
- **Update**: [Review findings](/notation/review-findings.md) — Agent review is a flat bar, not a card: severity counts as dots, `Reviewing {done}/{total}`, one line per lens only while a run is in flight, and `Clear {n}`.

- **Update**: [Review findings](/notation/review-findings.md) — each open finding's thread shows `↑ {n}/{total} ↓`, so stepping continues after the Agent review card has scrolled away.

- **Update**: [Review findings](/notation/review-findings.md) — a lens row shows activity only while it runs; narration is cut to one sentence without code blocks, so the final report's findings JSON no longer fills the card.

- **Update**: [Change description](/concepts/change-description.md) — a side-pane toggle icon at the topbar's right end (a panel with an in/out arrow) opens or closes the pane on the last-used tab.

- **Update**: [Change description](/concepts/change-description.md) — the description moved from a card above the diff to the side pane's Overview tab, next to Chat. A one-line Overview card stays above the diff; a description opens the tab on page load until you hide it; a diagram opens full size on click. Updated [Diff chat](/concepts/diff-chat.md), [Keyboard shortcuts](/notation/keyboard-shortcuts.md) (`o`) and [Agent activity](/notation/agent-activity.md).

- **Update**: Topbar regrouped: the stats sit beside the base/compare pickers, Refresh is an icon button (↻), **Review** is now **Agent review**, and **Finish review** is the one primary button, green with a pending-count pill. Updated [Agent review](/concepts/agent-review.md), [Finish review](/concepts/finish-review.md), [Change description](/concepts/change-description.md) and [Comment states](/notation/comment-states.md).
- **Update**: [Review findings](/notation/review-findings.md) adds the grey `stopped` lens phase: pressing Stop is a cancel, not an error.
- **Update**: [Comment thread](/concepts/comment-thread.md) defines an empty draft: it is not counted as open, has no Resolve button, and is discarded without an Undo toast.
- **Update**: [Diff chat](/concepts/diff-chat.md) — an empty chat offers starter questions that fill the input.

## 2026-10-18

- **Update**: [Change description](/concepts/change-description.md) — Generate's default prompt and the `prv describe` templates aim at the reviewer: Aim, What changes, Behavior (before/after), Review guide, with mermaid diagrams used actively (change map, sequence, data flow, dependencies).
- **Update**: [Change description](/concepts/change-description.md) — Generate's prompt is editable, the Overview renders ` ```mermaid ` blocks as diagrams, and the empty state offers Edit instead of Write.
- **Creation**: Added [Change description](/concepts/change-description.md) — `prv describe`, the Overview pane, and Generate (#81).
- **Update**: [Change description](/concepts/change-description.md) states the 1 MiB size limit and what each writer does over it.
- **Update**: [CLI targets](/notation/cli-targets.md) lists the forms of `prv describe`; [Agent activity](/notation/agent-activity.md) lists the Overview age texts.
- **Update**: [Agent settings](/concepts/agent-settings.md) — the settings button also sits in each comment thread's send row and in the Finish review card; [Comment thread](/concepts/comment-thread.md) links to it.
- **Update**: [Comment thread](/concepts/comment-thread.md) states when Send now needs text: a pending thread can be sent with an empty input.
- **Update**: A thread's Comment, Ask agent and Apply with agent buttons became one split button, Send now / Add to batch (#83). Updated [Comment thread](/concepts/comment-thread.md), [Finish review](/concepts/finish-review.md), [Diff chat](/concepts/diff-chat.md) (new `auto` run mode), [Agent review](/concepts/agent-review.md) and [Keyboard shortcuts](/notation/keyboard-shortcuts.md).
- **Update**: [Agent settings](/concepts/agent-settings.md) — Claude Code's models come from its cached model catalogue, shown by display name (Opus 5.5), with descriptions, per-model effort levels, and the account default (#84).
- **Update**: [Agent settings](/concepts/agent-settings.md) now describes the model list read from each CLI's files, the resolved `default`, the model description line, and effort levels that follow the selected model (#84).
- **Update**: [Diff lines](/notation/diff-lines.md) now describes the Rendered / Source toggle, moved into the card header, and `.markdown` files rendering in the File view.
- **Creation**: Added the [Concepts](/concepts/index.md) section with seven concepts; notation pages now link to the concept that owns each rule.
- **Creation**: Added the [Notation](/notation/index.md) section with nine concepts.
- **Removal**: Deleted `docs/superpowers/` (Nix install spec and plan) and `docs/ux-review-2026-09.md`.
