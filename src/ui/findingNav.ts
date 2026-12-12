import { createContext } from "react";

/**
 * Stepping between open agent-review findings from a finding's own thread.
 * The ↑/↓ on the Agent review card scroll that card away on the first jump,
 * so each finding's thread carries the same control, starting from itself.
 * App provides it; threads deep in a diff card read it without prop drilling.
 */
export type FindingNav = {
  /** This finding's place among the open findings, or undefined if it is not one. */
  position: (id: string) => { n: number; total: number } | undefined;
  /**
   * Re-read the findings' on-screen order (batched to one read per frame).
   * A finding's thread calls it when it mounts, since threads are drawn
   * after the cards render and would otherwise leave the labels stale.
   */
  refresh: () => void;
  /** Jump to the finding before or after `fromId` (wrapping). */
  step: (fromId: string, direction: 1 | -1) => void;
};

export const FindingNavContext = createContext<FindingNav | null>(null);
