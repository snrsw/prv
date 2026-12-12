---
type: UiNotation
title: Comment states
description: Open, resolved, and pending threads, and where a thread is placed.
resource: https://github.com/snrsw/prv/blob/main/src/shared/comments.ts
tags: [ui, comments]
generated: { by: claude-code/claude-opus-5-5, at: 2026-12-12T00:00:00Z }
---

# Status

A thread is `open` or `resolved`. A pending thread is an open one where you wrote the last message; the rule and the thread's fields are in [Comment thread](/concepts/comment-thread.md). [Finish review](/concepts/finish-review.md) sends every pending thread to the agent in one run.

| Badge              | Meaning                                                    |
| ------------------ | ---------------------------------------------------------- |
| `pending` (yellow) | Waiting for the agent; Finish review will send it          |
| `resolved` (green) | Closed; body hidden and thread dimmed. Reopen restores it. |
| (none)             | Open, and the agent wrote the last message                 |

The topbar's **Finish review** button is grey while no thread is pending. With pending threads it turns green and shows how many in a pill after the label.

`{n} open` in the topbar, and the count beside a file in the tree, count open threads. An empty draft is not counted; the rule is in [Comment thread](/concepts/comment-thread.md).

# Author

| Notation                  | Meaning                                                                                   |
| ------------------------- | ----------------------------------------------------------------------------------------- |
| `agent review` chip       | The thread came from an agent review; see [Review findings](/notation/review-findings.md) |
| Bubble message            | Written by you (role `user`)                                                              |
| Rendered Markdown message | Written by the agent (role `assistant`)                                                   |

# Placement

| Label or banner      | Meaning                                                                                 |
| -------------------- | --------------------------------------------------------------------------------------- |
| `{path}:{lines}`     | Anchored to those lines; the range format is in [Comment IDs](/notation/comment-ids.md) |
| `lines changed`      | The lines the comment was on no longer match the diff; shown without an anchor          |
| `File-level finding` | Not tied to any line                                                                    |
