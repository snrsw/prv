---
type: UiNotation
title: Review findings
description: Severity and lens values on agent-review comments, and lens run phases.
resource: https://github.com/snrsw/prv/blob/main/src/review/lenses.ts
tags: [ui, review, agent]
generated: { by: claude-code/claude-opus-5-5, at: 2026-12-12T14:30:00Z }
---

# Severity

Each finding carries one severity. An unknown or missing value is shown as `info`.

| Severity   | Pill                  |
| ---------- | --------------------- |
| `critical` | solid red, white text |
| `major`    | light red             |
| `minor`    | yellow                |
| `info`     | blue                  |

The **Agent review bar** above the diff counts open findings in this order, as a coloured dot and `{n} {severity}`; clicking a count jumps to the first open finding of that severity.

# Lens

The lens tag names which of the three review agents produced the finding. The tag shows the lens ID, not the label.

| Lens ID           | Label           | Looks for                                                                            |
| ----------------- | --------------- | ------------------------------------------------------------------------------------ |
| `correctness`     | Correctness     | Logic errors: wrong conditions, off-by-one, broken invariants, unhandled edge cases  |
| `silent-failures` | Silent failures | Failures nobody notices: swallowed exceptions, ignored exit codes, masking fallbacks |
| `test-coverage`   | Test coverage   | Changed behaviour that no test pins down                                             |

Each lens reports at most 8 findings per run.

# Run phase

| Phase   | Shown as         | Colour |
| ------- | ---------------- | ------ |
| queued  | `queued`         | grey   |
| running | `running`        | blue   |
| done    | `{n} finding(s)` | green  |
| error   | `error`          | red    |
| stopped | `stopped`        | grey   |

While a run is in flight, the bar reads `Reviewing {done}/{total}` and adds one line per lens under it: the lens ID, its phase, and, while it runs, its latest activity line. A narration line is cut to its first sentence, without code blocks. When the run ends the lens lines go, because the findings are the comment threads; a lens error stays as `⚠ {lens}: {error}`.

`stopped` means you pressed Stop: it is a cancel, not a failure, so no error line is shown. The bar reads `Stopped` once for the whole run.

# Stepping through findings

The Agent review bar's ↑/↓ jump to the previous / next open finding, across files and wrapping at the ends; `p` / `n` do the same. **Each open finding's thread also shows `↑ {n}/{total} ↓`**, its place among the open findings in reading order, so you can keep stepping from the finding you are on after the bar has scrolled away.

While a review runs, the topbar's **Agent review** button shows `Stop ({done}/{total})`. The bar's `Clear {n}` removes open findings that nobody has replied to.

The ID format of findings is in [Comment IDs](/notation/comment-ids.md).
