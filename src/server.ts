import { $ } from "bun";
import { buildPrompt, relativizeTarget, runTurn } from "./chat/agent";
import { readComments, writeComments } from "./comments/store";
import { runDescribe } from "./description/runner";
import {
  clearDescription,
  readCapped,
  readDescription,
  writeDescription,
} from "./description/store";
import { computeCalls } from "./calls/graph";
import { computeDeps } from "./deps/graph";
import { computeDiff } from "./diff/engine";
import type { DiffMode } from "./diff/types";
import { loadFile } from "./file/loader";
import { findSymbol, SYMBOL_NAME } from "./symbols/search";
import { runBatch } from "./batch/runner";
import { annotateDiff } from "./review/annotate";
import { LENSES } from "./review/lenses";
import { runReviewPanel, type TurnRunner } from "./review/runner";
import { loadModelList } from "./chat/models";
import { DEFAULT_CHAT_AGENT, isChatAgent, sanitizeChatSettings } from "./shared/chat";
import type { ChatClientFrame, ChatServerFrame, ChatWsData } from "./shared/chat";
import type { ReviewServerFrame, ReviewStart, ReviewWsData } from "./shared/review";
import type { BatchServerFrame, BatchStart, BatchWsData } from "./shared/batch";
import {
  descriptionBytes,
  descriptionTooLargeMessage,
  MAX_DESCRIPTION_BYTES,
  type DescribeServerFrame,
  type DescribeStart,
  sanitizeDescribeInstructions,
  type DescribeWsData,
} from "./shared/description";
import { isPendingComment, type Comment } from "./shared/comments";
import { decodeMode } from "./shared/modeQuery";
import index from "./ui/index.html";

export type ServerOptions = {
  port: number;
  defaultMode?: DiffMode;
  /** Enable frontend HMR + console forwarding. Dev only; off for the shipped binary. */
  development?: boolean;
  /** Injectable agent-turn runner so tests can script agent turns. */
  turnRunner?: TurnRunner;
  /** Where the change description is stored; default `process.cwd()`, like the comment store. */
  storeDir?: string;
};

/**
 * The largest PUT /api/description body read. JSON escaping can grow the
 * Markdown (a newline becomes `\n`), so this leaves room for it; the Markdown
 * itself is then held to `MAX_DESCRIPTION_BYTES`.
 */
const MAX_DESCRIPTION_BODY_BYTES = 2 * MAX_DESCRIPTION_BYTES + 1024;

/** Every WebSocket route's per-connection state, discriminated by `kind`. */
type WsData = ChatWsData | ReviewWsData | BatchWsData | DescribeWsData;

/**
 * Whether prv runs from its source tree (`bun src/cli.ts`, `bun test`) rather
 * than the compiled binary, whose modules live under Bun's virtual `$bunfs`
 * root (`/$bunfs/…`; `B:\~BUN\…` on Windows).
 */
const runningFromSource = !/\$bunfs|~BUN/.test(import.meta.path);

export function createServer(options: ServerOptions): Bun.Server<WsData> {
  const { defaultMode } = options;
  const turnRunner = options.turnRunner ?? runTurn;
  const storeDir = options.storeDir ?? process.cwd();

  return Bun.serve({
    port: options.port,
    // From source, the HTML import must go through Bun's HMR dev server: only
    // it emits cwd-independent asset URLs (`/_bun/asset/…`). The production
    // bundler writes them relative to `process.cwd()` at bundle time, and prv's
    // cwd is the repository under review, so from any directory other than the
    // prv checkout the page linked `/../../<cwd>/chunk-xxx.css` (#63). The
    // compiled binary embeds a prebuilt manifest and is unaffected.
    development: options.development
      ? { hmr: true, console: true }
      : runningFromSource
        ? { hmr: true, console: false }
        : false,
    routes: {
      "/": index,
      "/api/chat": (req, server) => {
        const data: ChatWsData = { kind: "chat", sessionId: null, agent: null, busy: false };
        if (server.upgrade(req, { data })) return undefined;
        return new Response("expected websocket upgrade", { status: 426 });
      },
      "/api/review": (req, server) => {
        const data: ReviewWsData = { kind: "review", busy: false };
        if (server.upgrade(req, { data })) return undefined;
        return new Response("expected websocket upgrade", { status: 426 });
      },
      "/api/batch": (req, server) => {
        const data: BatchWsData = { kind: "batch", busy: false };
        if (server.upgrade(req, { data })) return undefined;
        return new Response("expected websocket upgrade", { status: 426 });
      },
      "/api/describe": (req, server) => {
        const data: DescribeWsData = { kind: "describe", busy: false };
        if (server.upgrade(req, { data })) return undefined;
        return new Response("expected websocket upgrade", { status: 426 });
      },
      "/api/config": () => Response.json({ mode: defaultMode ?? null }),
      "/api/agents/models": {
        GET: async (req) => {
          const agent = new URL(req.url).searchParams.get("agent");
          if (!isChatAgent(agent)) {
            return Response.json({ error: "agent must be 'claude' or 'codex'" }, { status: 400 });
          }
          return Response.json(await loadModelList(agent));
        },
      },
      "/api/diff": {
        GET: async (req) => {
          const mode = decodeMode(new URL(req.url).searchParams) ?? defaultMode;
          if (!mode) return Response.json({ error: "no mode" }, { status: 400 });
          try {
            return Response.json(await computeDiff(mode));
          } catch (err) {
            return Response.json({ error: errorMessage(err) }, { status: 400 });
          }
        },
      },
      "/api/deps": {
        GET: async (req) => {
          const mode = decodeMode(new URL(req.url).searchParams) ?? defaultMode;
          if (!mode) return Response.json({ error: "no mode" }, { status: 400 });
          try {
            return Response.json(await computeDeps(mode, await computeDiff(mode)));
          } catch (err) {
            return Response.json({ error: errorMessage(err) }, { status: 400 });
          }
        },
      },
      "/api/calls": {
        GET: async (req) => {
          const mode = decodeMode(new URL(req.url).searchParams) ?? defaultMode;
          if (!mode) return Response.json({ error: "no mode" }, { status: 400 });
          try {
            return Response.json(await computeCalls(mode, await computeDiff(mode)));
          } catch (err) {
            return Response.json({ error: errorMessage(err) }, { status: 400 });
          }
        },
      },
      "/api/file": {
        GET: async (req) => {
          const params = new URL(req.url).searchParams;
          const mode = decodeMode(params) ?? defaultMode;
          if (!mode) return Response.json({ error: "no mode" }, { status: 400 });
          const file = params.get("file");
          if (!file) return Response.json({ error: "file required" }, { status: 400 });
          const side = params.get("side");
          if (side !== "new" && side !== "old") {
            return Response.json({ error: "side must be 'new' or 'old'" }, { status: 400 });
          }
          try {
            return Response.json(await loadFile(mode, file, side));
          } catch (err) {
            return Response.json({ error: errorMessage(err) }, { status: 400 });
          }
        },
      },
      "/api/symbol": {
        GET: async (req) => {
          const params = new URL(req.url).searchParams;
          const mode = decodeMode(params) ?? defaultMode;
          if (!mode) return Response.json({ error: "no mode" }, { status: 400 });
          const name = params.get("name") ?? "";
          if (!SYMBOL_NAME.test(name)) {
            return Response.json({ error: "name must be an identifier" }, { status: 400 });
          }
          const side = params.get("side");
          if (side !== "new" && side !== "old") {
            return Response.json({ error: "side must be 'new' or 'old'" }, { status: 400 });
          }
          try {
            return Response.json(await findSymbol(mode, name, side));
          } catch (err) {
            return Response.json({ error: errorMessage(err) }, { status: 400 });
          }
        },
      },
      "/api/refs": {
        GET: async (req) => {
          const cwd = new URL(req.url).searchParams.get("cwd");
          if (!cwd) return Response.json({ error: "cwd required" }, { status: 400 });
          const fmt = "%(symref)\t%(refname:short)";
          const r = await $`git -C ${cwd} for-each-ref --format=${fmt} refs/heads refs/remotes`
            .nothrow()
            .quiet();
          const branches = r.stdout
            .toString()
            .split("\n")
            .filter((line) => line.startsWith("\t"))
            .map((line) => line.slice(1));
          return Response.json({ branches });
        },
      },
      "/api/comments": {
        GET: async () => Response.json(await readComments()),
        PUT: async (req) => {
          const comments = (await req.json()) as Comment[];
          if (!Array.isArray(comments)) {
            return Response.json({ error: "expected an array" }, { status: 400 });
          }
          await writeComments(comments);
          return Response.json({ ok: true });
        },
      },
      // The change description lives next to the comment store; `prv describe`
      // writes the same file, so the UI re-reads it rather than caching it.
      "/api/description": {
        GET: async () => Response.json(await readDescription(storeDir)),
        PUT: async (req) => {
          // Never buffer more than the cap. Past it the body is drained and
          // discarded: answering before it is consumed stalls the client's
          // next request on the same keep-alive connection.
          const text = await readCapped(req.body, MAX_DESCRIPTION_BODY_BYTES, { drain: true });
          if (text === null) {
            return Response.json(
              { error: `the description is over the ${MAX_DESCRIPTION_BYTES}-byte limit (1 MiB)` },
              { status: 413 },
            );
          }
          let body: { markdown?: unknown } | null = null;
          try {
            body = JSON.parse(text) as { markdown?: unknown } | null;
          } catch {
            /* reported as a 400 below */
          }
          const markdown = body?.markdown;
          if (typeof markdown !== "string" || markdown.trim() === "") {
            return Response.json(
              { error: "expected { markdown: non-empty string }" },
              { status: 400 },
            );
          }
          const bytes = descriptionBytes(markdown);
          if (bytes > MAX_DESCRIPTION_BYTES) {
            return Response.json({ error: descriptionTooLargeMessage(bytes) }, { status: 413 });
          }
          return Response.json(await writeDescription(markdown, storeDir));
        },
        DELETE: async () => {
          await clearDescription(storeDir);
          return Response.json({ ok: true });
        },
      },
    },
    websocket: {
      async message(ws, raw) {
        const data = ws.data;
        if (data.kind === "review") {
          return handleReviewMessage(ws, data, raw, defaultMode, turnRunner);
        }
        if (data.kind === "batch") {
          return handleBatchMessage(ws, data, raw, turnRunner);
        }
        if (data.kind === "describe") {
          return handleDescribeMessage(ws, data, raw, defaultMode, turnRunner, storeDir);
        }
        return handleChatMessage(ws, data, raw, turnRunner);
      },
      close(ws) {
        // A client that disconnects mid-turn cancels it: kill the agent subprocess(es).
        ws.data.abort?.abort();
      },
    },
  });
}

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

/**
 * Handle one /api/chat message: run an agent turn and relay its events, or
 * abort the in-flight turn on `stop`. Every accepted ask terminates with
 * exactly one `done` (via finally), stopped or not; `busy` is a lone reply.
 */
async function handleChatMessage(
  ws: Bun.ServerWebSocket<WsData>,
  data: ChatWsData,
  raw: string | Buffer,
  turnRunner: TurnRunner,
): Promise<void> {
  const send = (frame: ChatServerFrame): void => {
    ws.send(JSON.stringify(frame));
  };

  let msg: ChatClientFrame;
  try {
    msg = JSON.parse(String(raw)) as ChatClientFrame;
  } catch {
    return;
  }
  if (msg.type === "stop") {
    // The session survives a stop, so the next ask still resumes it.
    data.abort?.abort();
    return;
  }
  if (msg.type !== "ask" || typeof msg.question !== "string") return;
  if (data.busy) {
    send({ type: "busy" });
    return;
  }

  data.busy = true;
  const abort = new AbortController();
  data.abort = abort;
  // Untrusted too: anything but "auto" runs read-only.
  const mode = msg.mode === "auto" ? "auto" : "ask";
  // The frame is untrusted input: keep only well-formed agent/model/effort values.
  const settings = sanitizeChatSettings(msg);
  const agent = settings.agent ?? DEFAULT_CHAT_AGENT;
  // A session is bound to the CLI that created it; a different agent cannot
  // resume it, so switching agents starts over (the client re-sends the diff).
  if (data.agent !== agent) {
    data.sessionId = null;
    data.agent = agent;
  }
  const isFirstTurn = !data.sessionId;
  const prompt = buildPrompt({
    diff: msg.diff ?? "",
    question: msg.question,
    isFirstTurn,
    mode,
  });
  try {
    for await (const event of turnRunner({
      cwd: process.cwd(),
      prompt,
      sessionId: data.sessionId ?? undefined,
      mode,
      ...settings,
      signal: abort.signal,
    })) {
      switch (event.kind) {
        case "session":
          data.sessionId = event.sessionId;
          send({ type: "session", sessionId: event.sessionId });
          break;
        case "text":
          send({ type: "chunk", text: event.text });
          break;
        case "progress":
          send({ type: "progress", text: event.text });
          break;
        case "tool":
          send({
            type: "tool",
            name: event.name,
            target: relativizeTarget(event.target, process.cwd()),
          });
          break;
        case "error":
          send({ type: "error", message: event.message });
          break;
        case "done":
          // `done` is emitted in the finally below, once the turn has
          // fully completed and `busy` is cleared — so a client that
          // fires its next question on `done` never races `busy`.
          break;
      }
    }
  } finally {
    data.busy = false;
    data.abort = undefined;
    send({ type: "done" });
  }
}

/**
 * Handle one /api/review message: compute + annotate the requested diff, then
 * run the lens panel, streaming its frames. Every accepted start terminates
 * with exactly one `done` (via finally); `busy` is a lone reply.
 */
async function handleReviewMessage(
  ws: Bun.ServerWebSocket<WsData>,
  data: ReviewWsData,
  raw: string | Buffer,
  defaultMode: DiffMode | undefined,
  turnRunner: TurnRunner,
): Promise<void> {
  const send = (frame: ReviewServerFrame): void => {
    ws.send(JSON.stringify(frame));
  };

  let msg: ReviewStart;
  try {
    msg = JSON.parse(String(raw)) as ReviewStart;
  } catch {
    return;
  }
  if (msg.type !== "start" || typeof msg.modeQuery !== "string") return;
  if (data.busy) {
    send({ type: "busy" });
    return;
  }

  data.busy = true;
  data.abort = new AbortController();
  try {
    const mode = decodeMode(new URLSearchParams(msg.modeQuery)) ?? defaultMode;
    if (!mode) {
      send({ type: "error", message: "no diff mode" });
      return;
    }
    const files = await computeDiff(mode);
    const annotatedDiff = annotateDiff(files);
    if (annotatedDiff === "") {
      send({ type: "error", message: "no reviewable changes" });
      return;
    }
    const runId = crypto.randomUUID().slice(0, 8);
    send({ type: "run", runId, lenses: LENSES.map((l) => l.id) });
    await runReviewPanel({
      annotatedDiff,
      cwd: mode.cwd,
      emit: send,
      signal: data.abort.signal,
      // Untrusted frame: keep only well-formed agent/model/effort values.
      settings: sanitizeChatSettings(msg),
      turnRunner,
    });
  } catch (err) {
    send({ type: "error", message: errorMessage(err) });
  } finally {
    data.busy = false;
    data.abort = undefined;
    send({ type: "done" });
  }
}

/**
 * Whether a client-sent value has the shape the batch prompt reads: identity,
 * line keys, anchor lines and a transcript. Anything else is dropped rather
 * than half-described to the agent.
 */
function isBatchComment(value: unknown): value is Comment {
  if (typeof value !== "object" || value === null) return false;
  const c = value as Record<string, unknown>;
  const isKey = (k: unknown): boolean => typeof k === "object" && k !== null;
  return (
    typeof c.id === "string" &&
    c.id !== "" &&
    typeof c.file === "string" &&
    isKey(c.start) &&
    isKey(c.end) &&
    Array.isArray(c.anchorText) &&
    c.anchorText.every((l) => typeof l === "string") &&
    Array.isArray(c.messages) &&
    c.messages.every(
      (m) =>
        typeof m === "object" &&
        m !== null &&
        ((m as { role?: unknown }).role === "user" ||
          (m as { role?: unknown }).role === "assistant") &&
        typeof (m as { text?: unknown }).text === "string",
    )
  );
}

/**
 * Handle one /api/batch message: address every pending comment thread the
 * client sent in a single apply-mode turn, streaming the agent's activity.
 * Every accepted start terminates with exactly one `done` (via finally);
 * `busy` is a lone reply. Like the chat panel's apply turns, the agent runs in
 * prv's own cwd — the repository under review — not in a diff mode's cwd.
 */
async function handleBatchMessage(
  ws: Bun.ServerWebSocket<WsData>,
  data: BatchWsData,
  raw: string | Buffer,
  turnRunner: TurnRunner,
): Promise<void> {
  const send = (frame: BatchServerFrame): void => {
    ws.send(JSON.stringify(frame));
  };

  let msg: BatchStart;
  try {
    msg = JSON.parse(String(raw)) as BatchStart;
  } catch {
    return;
  }
  if (msg.type !== "start" || !Array.isArray(msg.comments)) return;
  if (data.busy) {
    send({ type: "busy" });
    return;
  }

  data.busy = true;
  data.abort = new AbortController();
  try {
    // The client should only send pending threads; re-check, so a stale frame
    // never makes the agent answer a thread it has already answered.
    const comments = msg.comments.filter(isBatchComment).filter(isPendingComment);
    if (comments.length === 0) {
      send({ type: "error", message: "no pending comments" });
      return;
    }
    const instructions = typeof msg.instructions === "string" ? msg.instructions.trim() : "";
    const runId = crypto.randomUUID().slice(0, 8);
    send({ type: "run", runId, count: comments.length });
    await runBatch({
      comments,
      instructions,
      cwd: process.cwd(),
      emit: send,
      signal: data.abort.signal,
      // Untrusted frame: keep only well-formed agent/model/effort values.
      settings: sanitizeChatSettings(msg),
      turnRunner,
    });
  } catch (err) {
    send({ type: "error", message: errorMessage(err) });
  } finally {
    data.busy = false;
    data.abort = undefined;
    send({ type: "done" });
  }
}

/**
 * Handle one /api/describe message: compute the requested diff, then run one
 * read-only turn that drafts the change description and saves it. Every
 * accepted start terminates with exactly one `done` (via finally); `busy` is a
 * lone reply. The agent runs in the diff mode's cwd, like a review; the
 * description is saved in `storeDir` (prv's own cwd), next to the comment store.
 */
async function handleDescribeMessage(
  ws: Bun.ServerWebSocket<WsData>,
  data: DescribeWsData,
  raw: string | Buffer,
  defaultMode: DiffMode | undefined,
  turnRunner: TurnRunner,
  storeDir: string,
): Promise<void> {
  const send = (frame: DescribeServerFrame): void => {
    ws.send(JSON.stringify(frame));
  };

  let msg: DescribeStart;
  try {
    msg = JSON.parse(String(raw)) as DescribeStart;
  } catch {
    return;
  }
  if (msg.type !== "start" || typeof msg.modeQuery !== "string") return;
  if (data.busy) {
    send({ type: "busy" });
    return;
  }

  data.busy = true;
  data.abort = new AbortController();
  try {
    const mode = decodeMode(new URLSearchParams(msg.modeQuery)) ?? defaultMode;
    if (!mode) {
      send({ type: "error", message: "no diff mode" });
      return;
    }
    const files = await computeDiff(mode);
    if (files.length === 0) {
      send({ type: "error", message: "no changes to describe" });
      return;
    }
    await runDescribe({
      files,
      cwd: mode.cwd,
      storeDir,
      emit: send,
      signal: data.abort.signal,
      // Untrusted frame: keep only well-formed agent/model/effort values.
      settings: sanitizeChatSettings(msg),
      instructions: sanitizeDescribeInstructions(msg.instructions),
      turnRunner,
    });
  } catch (err) {
    send({ type: "error", message: errorMessage(err) });
  } finally {
    data.busy = false;
    data.abort = undefined;
    send({ type: "done" });
  }
}
