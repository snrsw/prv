# prv — Pull-Request like View

Local GitHub-style diff viewer for git repositories. Designed for two workflows:

- **Review AI-agent changes before committing** — `prv` opens a browser at a PR-style view of `HEAD` vs working tree.
- **Compare two refs** — `prv diff main feature` gives the same PR-style view for any two branches, tags, or SHAs.

## Install

Install with Nix (flakes enabled):

```sh
nix run github:snrsw/prv                 # run without installing
nix run github:snrsw/prv -- diff main HEAD   # pass args after --
nix profile install github:snrsw/prv     # install to your profile
nix profile upgrade prv                  # later: upgrade
nix profile remove prv                   # later: remove
```

Pin to a released tag for reproducibility:

```sh
nix run github:snrsw/prv/v0.1.0
```

Add to a home-manager config (`prv.url = "github:snrsw/prv";` in your flake inputs):

```nix
home.packages = [ inputs.prv.packages.${pkgs.system}.default ];
```

Or NixOS:

```nix
environment.systemPackages = [ inputs.prv.packages.${pkgs.system}.default ];
```

**Notes**

- macOS opens your browser with `open`; Linux uses `xdg-open`. On a headless/SSH box no browser opens — use the printed URL (or pass `--no-open`).
- The Nix package targets Linux and macOS only (not Windows).
- The "chat about the diff" / AI-review feature needs a local coding agent installed separately — Claude Code (the `claude` CLI) or OpenAI Codex (the `codex` CLI); core diff viewing works without either.

## Usage

```sh
prv                                # HEAD vs working tree
prv <path>                         # HEAD vs working tree, scoped to one file or directory
prv ~/.claude/plans/x.md           # a file git can't diff is shown whole
prv diff <refA> <refB>             # ref vs ref in the current repo

prv --port 8765                    # pin port
prv --no-open                      # don't auto-open browser
```

prv compares git refs, so it runs inside a git repository. Both `diff` arguments are resolved as refs — a branch, tag, SHA, or `HEAD` — and a name that resolves to none of those is an error. Comparing plain directories is not supported.

The one exception is `prv <path>` on a path git's diff cannot show: a file outside any repository, or one the repository ignores (a plan under `.claude/plans/`, say). prv then shows the file whole, as an added file, so it can still be read, commented on, and reviewed or discussed with the agent. A directory shows every file under it.

### Diff chat

The **Chat** button opens a read-only conversation with your local coding agent about the current diff. The **agent** picker next to Send chooses which CLI answers — **Claude Code** (`claude`, the default) or **Codex** (`codex`). The **model** and **effort** pickers map to that CLI's own setting (`claude --model` / `claude --effort`; `codex --model` / Codex's `model_reasoning_effort`); leave either on `default` to use the CLI's configured value, which the entry names when known (e.g. `default (gpt-6.1-sol)`). The model list comes from the CLI itself: for Claude, the models in its cached model catalogue (`~/.claude/cache/model-catalog/`) by display name — Opus 5.5, Fable 5.1, … — with their descriptions and effort levels, falling back to the aliases (`fable`, `opus`, `sonnet`, `haiku`); for Codex, the models in its catalogue (`~/.codex/models_cache.json`) with their descriptions, and the effort list follows the selected model's supported levels. A **custom…** entry takes any full model name. The choice is remembered in the browser and also applies to inline comment threads ("Send now"), to agent reviews, and to Finish review. Switching agents mid-conversation starts a fresh session, since neither CLI can resume the other's.

With Codex, read-only chat runs `codex exec` in its `read-only` sandbox, and "Send now" and Finish review run in `workspace-write`; approvals are set to `never` because there is no one to answer them.

### Agent review

The **Agent review** button in the topbar runs three read-only review agents in parallel over the current diff — correctness, silent failures, and test coverage. Their findings land as inline review comments, anchored to the diff lines they cite (with severity and lens badges). Each one is a normal comment thread: reply to it with "Send now" (the agent fixes it or answers) or "Add to batch" (for Finish review), resolve or delete it. Re-running a review stacks new comments; The flat Agent review bar above the diff counts open findings by severity, steps through them (↑/↓), and **Clear** removes open ones no human has replied to. Stop cancels an in-flight run.

Like the diff chat, this needs the selected agent's CLI installed and logged in — Claude Code (`claude`) or Codex (`codex`). Each review spawns three runs of that CLI over the whole diff.

### Finish review

Each thread has one split send button; the caret next to it picks the action, and `Enter` runs the selected one. The choice is remembered across threads and reloads.

- **Add to batch** (the default) just saves your note; the thread shows a `pending` badge.
- **Send now** runs the agent on this thread at once. The agent decides whether the comment asks for a change: if so it edits the files, otherwise it only answers. The diff refreshes when the run ends. On a pending thread, Send now with an empty input sends the saved comment alone.

When you are done reading, **Finish review** (the topbar's green button, with the pending count) lists every pending thread — hand-written comments and your replies to agent findings alike — with an optional note for the whole batch, and sends them to the agent in one apply-mode run. The agent edits the files, then answers each thread: its reply lands on the thread, and a thread it considers addressed is resolved (Reopen is one click). The diff refreshes when the run ends; Stop cancels it.

A thread is _pending_ when it is open and its last message is yours.

### Overview (change description)

The **Overview** tab of the side pane (next to Chat) shows, beside the diff, a PR-body-like description of the changes — summary and what changed, plus data flow, dependencies, and blast radius when they apply — rendered as Markdown (` ```mermaid ` blocks become diagrams), with when it was last updated. It is one file per repository, `.prv/description.md`, written by an agent with `prv describe` (see below), by **Generate** (the selected agent drafts it read-only from the current diff, following a prompt you can edit; Stop cancels), or by hand with **Edit**. prv re-reads it on Refresh and when the tab regains focus, so a description an agent writes while prv is open shows up without a restart. `o` opens or hides the tab; on page load a description opens the tab, until you hide it. Clicking a diagram shows it full size.

## Use with Claude Code

prv ships as a Claude Code plugin (requires the `prv` binary on PATH — install it with Nix as above):

```sh
claude plugin marketplace add snrsw/prv
claude plugin install prv@prv
```

This adds:

- **`/prv`** — launches the review UI on the current repo state, or on two refs/paths (`/prv main feature`).
- **`prv-review` skill** — teaches the agent to read and act on review comments headlessly, and to describe its changes with `prv describe`.

### Headless review comments (for agents and scripts)

The same review comments the browser UI shows live in `.prv/comments.json` and can be driven from the CLI — no server needed:

```sh
prv comments list --unresolved --json   # what needs attention
prv comment src/app.ts:42 "This branch is dead code."
prv reply c:_42:_42 "Fixed: removed the branch."
prv resolve c:_42:_42
```

A typical agent loop: list unresolved comments, make the requested change, reply on the thread, resolve. Notes:

- Run from the repo root — comments are stored under the current directory.
- `prv comment` anchors to lines of the `HEAD` vs working-tree diff (changed lines plus nearby context), so CLI-created comments render in the UI on the right lines.
- Use `--json` for machine-readable output; errors exit 1 with a message on stderr.

### Change description (for agents)

After making changes, an agent explains them in the Overview pane with `prv describe`, which saves Markdown from stdin (or `--file <path>`) to `.prv/description.md`:

````sh
prv describe <<'EOF'
## Aim
Stop password guessing on the login endpoint.

## What changes
```mermaid
flowchart LR
  C[client] --> L[POST /login]
  L --> R[rate limiter]:::new
  L --> A[auth]
  classDef new fill:#dafbe1,stroke:#1a7f37,color:#1f2328
````

- Login rejects a sixth attempt from one IP within a minute.

## Behavior

| Where         | Before             | After                     |
| ------------- | ------------------ | ------------------------- |
| `POST /login` | unlimited attempts | 429 after five per minute |

## Review guide

- `src/auth/login.ts`: the window reset logic is the only real change.
- Clients that retry login in a loop now hit 429.
- Tests and docs are mechanical.
  EOF
  prv describe --show # print it (exit 1 if there is none)
  prv describe --clear # remove it

````

The description is for the reviewer: why the change exists (Aim), what it does (What changes), how behavior differs (Behavior), and where to look closely (Review guide). Use ` ```mermaid ` diagrams actively — a change map in What changes, a sequence diagram for changed interactions, and Data flow or Dependencies diagrams when those change — with new / changed / removed nodes marked. Each call replaces the whole description; update it after every round of changes.

## Development

The repo ships a Nix flake; `direnv allow` will drop you into a shell with `bun` and `git`.

```sh
bun install
bun test
bun run dev
````

To run the source checkout against another repository, start it from that
repository's directory: `PRV_DEV=1 bun --hot /path/to/prv/src/cli.ts`.

### Releasing

Releases are cut by [tagpr](https://github.com/Songmu/tagpr). Merging any PR into `main` opens — or updates — a **Release for vX.Y.Z** pull request that bumps the version files and the changelog. Merging that release PR tags the version and publishes the GitHub Release.

- The version lives in `package.json` and `.claude-plugin/plugin.json`; tagpr keeps them in step. `flake.nix` reads `package.json`, so the Nix package version and `prv --version` follow along.
- The release PR bumps the patch digit by default. Add a `minor` or `major` label to it to bump those instead.
- CI does not run on the release PR, because pull requests opened with the default `GITHUB_TOKEN` do not trigger `pull_request` workflows.

## Status

Pre-alpha. See [plan](./plan.md) for the implementation roadmap.
