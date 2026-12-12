import type { ReviewSeverity } from "../../shared/comments";
import type { LensPhase, ReviewRun } from "../useReview";
import { ChatMessageList } from "./ChatMessageList";
import { SparkleIcon } from "./icons";

const PHASE_LABEL: Record<LensPhase, string> = {
  queued: "queued",
  running: "running",
  done: "done",
  error: "error",
  stopped: "stopped",
};

/** Summary order: worst first, matching how a reader triages. */
const SEVERITIES: ReviewSeverity[] = ["critical", "major", "minor", "info"];

/**
 * The Agent review bar above the diff: a flat toolbar row, not a card. It
 * reads as a status line for the findings — the run state, a count per
 * severity (each jumps to its first open finding), ↑/↓ that step through the
 * open findings across files (#58), and Clear agent comments.
 *
 * While a run is in flight, each lens adds one quiet line under the row with
 * its state and latest activity; once the run ends those lines go, because
 * the findings are the comment threads. Errors stay. Visibility is owned by
 * App.
 */
export function ReviewPanel({
  run,
  openAgentCount,
  bySeverity,
  clearableCount,
  onClear,
  onJump,
  onJumpToSeverity,
}: {
  run: ReviewRun | null;
  openAgentCount: number;
  bySeverity: Partial<Record<ReviewSeverity, number>>;
  clearableCount: number;
  onClear: () => void;
  onJump: (direction: 1 | -1) => void;
  onJumpToSeverity: (severity: ReviewSeverity) => void;
}) {
  const lenses = run ? Object.entries(run.lenses) : [];
  const done = lenses.filter(([, l]) => l.phase !== "queued" && l.phase !== "running").length;
  const lensErrors = lenses.filter(([, l]) => l.error);

  return (
    <section className="review-bar" aria-label="Agent review">
      <div className="review-bar-row">
        <span className="review-bar-title">
          <SparkleIcon />
          Agent review
        </span>
        {run?.running && (
          <span className="review-bar-status is-running">
            <span className="review-bar-pulse" aria-hidden="true" />
            Reviewing {done}/{lenses.length}
          </span>
        )}
        {run?.stopped && <span className="review-bar-status">Stopped</span>}
        {!run?.running && openAgentCount === 0 && (
          <span className="review-bar-status">No open findings</span>
        )}
        {SEVERITIES.map((severity) => {
          const n = bySeverity[severity] ?? 0;
          if (n === 0) return null;
          return (
            <button
              key={severity}
              type="button"
              className="review-bar-severity"
              title={`Go to the first open ${severity} finding`}
              onClick={() => onJumpToSeverity(severity)}
            >
              <span className={`review-bar-dot review-bar-dot-${severity}`} aria-hidden="true" />
              <span className="review-bar-severity-n">{n}</span> {severity}
            </button>
          );
        })}
        {openAgentCount > 0 && (
          <span className="review-bar-nav" aria-label="Open findings">
            <button
              type="button"
              className="review-bar-btn"
              title="Previous finding (p)"
              aria-label="Previous finding"
              onClick={() => onJump(-1)}
            >
              ↑
            </button>
            <button
              type="button"
              className="review-bar-btn"
              title="Next finding (n)"
              aria-label="Next finding"
              onClick={() => onJump(1)}
            >
              ↓
            </button>
          </span>
        )}
        <span className="review-bar-spacer" />
        {clearableCount > 0 && (
          <button
            type="button"
            className="review-bar-btn review-bar-clear"
            title="Remove open agent findings that nobody has replied to"
            onClick={onClear}
          >
            Clear {clearableCount}
          </button>
        )}
      </div>
      {run?.error && <div className="review-bar-error">⚠ {run.error}</div>}
      {run?.running &&
        lenses.map(([id, lens]) => {
          const last = lens.activity.at(-1);
          return (
            <div className="review-lens" key={id}>
              <span className="review-lens-name">{id}</span>
              <span className={`review-lens-state review-lens-state-${lens.phase}`}>
                {lens.phase === "done"
                  ? `${lens.findings} finding${lens.findings === 1 ? "" : "s"}`
                  : PHASE_LABEL[lens.phase]}
              </span>
              <div className="review-lens-activity">
                {/* Only the latest line: the lens's current step. */}
                {lens.phase === "running" && last && (
                  <ChatMessageList messages={[last]} streaming={false} />
                )}
              </div>
            </div>
          );
        })}
      {lensErrors.map(([id, lens]) => (
        <div className="review-bar-error" key={id}>
          ⚠ {id}: {lens.error}
        </div>
      ))}
    </section>
  );
}
