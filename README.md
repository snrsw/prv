# prv — Pull-Request like View

A local, GitHub-style diff viewer for reviewing changes before you commit — especially changes a coding agent made.

![prv showing a diff, with the sidebar's Calls graph tracing the call chain through search: its direct callers and callees solid, the rest of the chain dashed](./assets/screenshot.png)

- **Review** `HEAD` against your working tree, or any two refs, as a pull request.
- **Navigate** by directory, by import, or by call: the Deps view shows how the changed files import each other, and the Calls view how the changed functions call each other, each as a graph or a tree. Hover a node to trace its whole chain, `A → B → C → D`.
- **Jump to code**: click a name in the diff to go to its definition, with its definitions and references listed in the side pane.
- **Comment** on lines, then send the comments to your coding agent, one at a time or as a batch.
- **Ask an agent** to review the diff, chat about it, or describe it.

Agent features use your local [Claude Code](https://claude.com/claude-code) (`claude`) or [Codex](https://github.com/openai/codex) (`codex`) CLI. Viewing diffs needs neither.

## Install

With Nix (flakes enabled):

```sh
nix run github:snrsw/prv              # try it
nix profile install github:snrsw/prv  # install
```

Linux and macOS only.

## Usage

Run inside a git repository:

```sh
prv                    # HEAD vs working tree
prv <path>             # the same, scoped to a file or directory
prv diff <ref> <ref>   # two branches, tags, or SHAs
prv --help             # all options, and the comment and describe subcommands
```

A file git can't diff, such as one outside the repository or one it ignores, is shown whole.

## Jump to code

Click a name in the diff to jump to its definition. The side pane's **Symbol** tab lists every definition, with its code, and every reference, so you can see where a changed function is used without leaving the review.

![The side pane's Symbol tab for langOf, listing three definitions with their code and six references, next to the diff at the definition](./assets/code-navigation.png)

## Comment with your agent

Drag across lines in the gutter to comment on them. **Send now** gives the comment to your agent right away: it answers in the thread, or edits the files if you asked for a change. **Add to batch** holds the comment until **Finish review** sends all pending comments together.

![A comment on three lines of depForest.ts asking why tests sort last, answered by Claude Code in the thread](./assets/comment-thread.png)

## Use with Claude Code or Codex

Install the prv plugin in your agent:

```sh
# Claude Code
claude plugin marketplace add snrsw/prv
claude plugin install prv@prv

# Codex
codex plugin marketplace add snrsw/prv
codex plugin add prv@prv
```

The plugin's `prv-review` skill lets the agent read and answer your review comments from the CLI (`prv comments list`, `prv reply`, `prv resolve`) and describe its changes with `prv describe`. Claude Code also gets a `/prv` command that opens the review UI.

## Docs

[`docs/`](./docs/index.md) explains each feature ([concepts](./docs/concepts/index.md)) and every badge, ID, and shortcut you see ([notation](./docs/notation/index.md)).

## Development

```sh
direnv allow   # Nix shell with bun and git
bun install
bun test
bun run dev
```

To try a source checkout on another repository, run `PRV_DEV=1 bun --hot /path/to/prv/src/cli.ts` from that repository.

Merging into `main` updates a tagpr **Release for vX.Y.Z** pull request. Merging that pull request tags the release and publishes it. The release bumps the patch version unless the pull request has a `minor` or `major` label.

Status: pre-alpha.
