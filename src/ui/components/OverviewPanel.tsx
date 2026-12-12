import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { DEFAULT_DESCRIBE_INSTRUCTIONS, type Description } from "../../shared/description";
import { descriptionSummary } from "../sidePane";
import { formatUpdatedAt, type DescribeRun } from "../useDescription";
import { ChatMessageList } from "./ChatMessageList";
import { Markdown } from "./Markdown";

const INSTRUCTIONS_KEY = "prv:describeInstructions";

function readInstructions(): string {
  try {
    return window.localStorage.getItem(INSTRUCTIONS_KEY) ?? DEFAULT_DESCRIBE_INSTRUCTIONS;
  } catch {
    return DEFAULT_DESCRIBE_INSTRUCTIONS;
  }
}

/** Remember the last prompt used; the default is stored as "nothing". */
function writeInstructions(value: string): void {
  try {
    if (value === DEFAULT_DESCRIBE_INSTRUCTIONS) window.localStorage.removeItem(INSTRUCTIONS_KEY);
    else window.localStorage.setItem(INSTRUCTIONS_KEY, value);
  } catch {
    /* localStorage unavailable; the prompt is used for this run only */
  }
}

/** Re-render once a minute so "updated 5 min ago" stays true. */
function useMinuteTick(): void {
  const [, setTick] = useState(0);
  useEffect(() => {
    const id = window.setInterval(() => setTick((t) => t + 1), 60_000);
    return () => window.clearInterval(id);
  }, []);
}

/**
 * The one-line Overview card at the top of the diff. It says what the change
 * is about (the description's first line of prose) and opens the Overview tab
 * of the side pane, where the description is read and edited beside the code.
 */
export function OverviewStrip({
  description,
  run,
  paneShowing,
  onToggle,
}: {
  description: Description | null;
  run: DescribeRun | null;
  /** The side pane is open on the Overview tab. */
  paneShowing: boolean;
  onToggle: () => void;
}) {
  useMinuteTick();
  const running = run !== null && run.running;
  const failed = run !== null && !running && run.error !== undefined;
  const summary = description ? descriptionSummary(description.markdown) : "";

  return (
    <section className="review-card overview-strip" aria-label="Overview">
      <span className="review-card-title">Overview</span>
      <span
        className={"overview-strip-summary" + (summary ? "" : " is-empty")}
        title={summary || undefined}
      >
        {running ? "generating…" : failed ? `⚠ ${run.error}` : summary || "No description yet"}
      </span>
      {!running && description && (
        <span className="overview-updated" title={description.updatedAt}>
          {formatUpdatedAt(description.updatedAt)}
        </span>
      )}
      <button
        type="button"
        className="prv-thread-btn"
        aria-pressed={paneShowing}
        title={
          paneShowing ? "Hide the Overview tab (o)" : "Show the description beside the diff (o)"
        }
        onClick={onToggle}
      >
        {paneShowing ? "Hide" : description ? "Open" : "Write one"}
      </button>
    </section>
  );
}

/**
 * The Overview tab of the side pane: the change description rendered as
 * Markdown, like a pull request body, in a column that scrolls on its own so
 * its review guide stays beside the code. It has five faces — the
 * description, an empty state, a textarea while editing, the Generate prompt
 * (editable, remembered in localStorage), and the agent's activity while
 * Generate runs. The description itself is owned by useDescription; the pane
 * only keeps the draft and the prompt.
 *
 * A diagram is often wider than the pane: clicking one shows it full size
 * over the page.
 */
export function OverviewPane({
  description,
  run,
  saveError,
  canGenerate,
  onGenerate,
  onStop,
  onDismissRun,
  onSave,
}: {
  description: Description | null;
  run: DescribeRun | null;
  saveError: string | null;
  /** False when there is no diff to describe. */
  canGenerate: boolean;
  /** Run Generate with these instructions (the editable part of the prompt). */
  onGenerate: (instructions: string) => void;
  onStop: () => void;
  onDismissRun: () => void;
  onSave: (markdown: string) => Promise<boolean>;
}) {
  useMinuteTick();
  const [draft, setDraft] = useState<string | null>(null);
  // The Generate prompt while it is open for editing; null = closed.
  const [prompt, setPrompt] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  // The diagram shown full size, as sanitized SVG markup from the rendered body.
  const [zoomed, setZoomed] = useState<string | null>(null);
  const running = run !== null && run.running;
  const editing = draft !== null || prompt !== null;
  const endRef = useRef<HTMLDivElement>(null);

  // Follow the activity as it streams, like the Finish review card.
  useEffect(() => {
    if (running) endRef.current?.scrollIntoView({ block: "nearest" });
  }, [run?.activity, running]);

  const generate = () => {
    if (prompt === null || prompt.trim() === "") return;
    writeInstructions(prompt);
    setPrompt(null);
    onGenerate(prompt);
  };
  const save = async () => {
    if (draft === null || draft.trim() === "") return;
    setSaving(true);
    const saved = await onSave(draft);
    setSaving(false);
    if (saved) setDraft(null);
  };

  return (
    <div className="overview-pane">
      <div className="chat-header">
        <span className="overview-pane-status">
          {running ? (
            <span className="review-card-running">generating…</span>
          ) : description ? (
            <span className="overview-updated" title={description.updatedAt}>
              {formatUpdatedAt(description.updatedAt)}
            </span>
          ) : null}
        </span>
        {!editing &&
          (running ? (
            <button type="button" className="chat-reset" onClick={onStop}>
              Stop
            </button>
          ) : (
            <span className="overview-pane-actions">
              <button
                type="button"
                className="chat-reset"
                onClick={() => setDraft(description?.markdown ?? "")}
              >
                Edit
              </button>
              <button
                type="button"
                className="chat-reset"
                disabled={!canGenerate}
                title="Ask the selected agent to describe the current diff"
                onClick={() => setPrompt(readInstructions())}
              >
                {description ? "Regenerate" : "Generate"}
              </button>
            </span>
          ))}
      </div>

      <div className="overview-pane-scroll">
        {run && !running && run.error && (
          <div className="batch-summary">
            <span className="batch-summary-error">⚠ {run.error}</span>
            <span className="review-card-spacer" />
            <button type="button" className="prv-thread-btn" onClick={onDismissRun}>
              Dismiss
            </button>
          </div>
        )}
        {running && (
          <div className="batch-activity">
            <ChatMessageList messages={run.activity} streaming={false} />
            {run.activity.length === 0 && <span className="batch-note">starting the agent…</span>}
            <div ref={endRef} />
          </div>
        )}
        {prompt !== null ? (
          <div className="batch-form overview-form">
            <label className="batch-note" htmlFor="overview-prompt">
              Prompt — what the agent should write. The diff and the read-only rule are added for
              you.
            </label>
            <textarea
              id="overview-prompt"
              className="chat-input overview-input"
              rows={10}
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
            />
            <div className="prv-thread-confirm-actions">
              <button
                type="button"
                className="chat-send"
                disabled={prompt.trim() === ""}
                onClick={generate}
              >
                Generate
              </button>
              <button
                type="button"
                className="prv-thread-btn"
                disabled={prompt === DEFAULT_DESCRIBE_INSTRUCTIONS}
                onClick={() => setPrompt(DEFAULT_DESCRIBE_INSTRUCTIONS)}
              >
                Reset to default
              </button>
              <button type="button" className="prv-thread-btn" onClick={() => setPrompt(null)}>
                Cancel
              </button>
            </div>
          </div>
        ) : draft !== null ? (
          <div className="batch-form overview-form">
            <textarea
              className="chat-input overview-input"
              aria-label="Description (Markdown)"
              rows={16}
              placeholder="## Aim&#10;&#10;## What changes&#10;&#10;## Behavior&#10;&#10;## Review guide"
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
            />
            {saveError && <span className="batch-summary-error">⚠ {saveError}</span>}
            <div className="prv-thread-confirm-actions">
              <button
                type="button"
                className="chat-send"
                disabled={saving || draft.trim() === ""}
                onClick={save}
              >
                {saving ? "Saving…" : "Save"}
              </button>
              <button type="button" className="prv-thread-btn" onClick={() => setDraft(null)}>
                Cancel
              </button>
            </div>
          </div>
        ) : description ? (
          // Clicks only open a diagram; links and text selection work as before.
          <div
            className="overview-body"
            onClick={(e) => {
              const figure = (e.target as HTMLElement).closest(".mermaid-diagram");
              if (figure) setZoomed(figure.innerHTML);
            }}
          >
            <Markdown source={description.markdown} mermaid />
          </div>
        ) : (
          !running && (
            <div className="chat-empty overview-empty">
              No description yet. Write one with Edit, draft one with Generate, or have an agent
              pipe one into <code>prv describe</code>.
            </div>
          )
        )}
      </div>

      {zoomed !== null && <DiagramZoom svg={zoomed} onClose={() => setZoomed(null)} />}
    </div>
  );
}

/**
 * A diagram shown full size over the page. `svg` is markup the Overview body
 * already holds, sanitized by mermaid.ts when it was rendered. Escape, the
 * close button or a click on the backdrop closes it.
 */
function DiagramZoom({ svg, onClose }: { svg: string; onClose: () => void }) {
  const closeRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [onClose]);

  // Portalled to <body>: inside the sticky side pane it would share the
  // pane's stacking context and sit under the diff cards.
  return createPortal(
    <div className="diagram-zoom-backdrop" onClick={onClose}>
      <div
        className="diagram-zoom"
        role="dialog"
        aria-modal="true"
        aria-label="Diagram"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          ref={closeRef}
          type="button"
          className="prv-thread-close diagram-zoom-close"
          aria-label="Close diagram"
          onClick={onClose}
        >
          ×
        </button>
        {/* Already-sanitized SVG from the rendered description (see above). */}
        <div className="diagram-zoom-body" dangerouslySetInnerHTML={{ __html: svg }} />
      </div>
    </div>,
    document.body,
  );
}
