/**
 * The right-hand side pane holds two tabs: Overview (the change description)
 * and Chat. Pure state rules live here so they can be unit-tested; App owns
 * the state itself.
 */

export type SideTab = "overview" | "chat";

export type SidePaneState = { open: boolean; tab: SideTab };

/**
 * A toggle request for one tab, like the Chat button or a shortcut. Asking
 * for the tab already showing closes the pane; asking for any other tab, or
 * asking while the pane is closed, opens the pane on that tab.
 */
export function toggleSideTab(state: SidePaneState, tab: SideTab): SidePaneState {
  if (state.open && state.tab === tab) return { ...state, open: false };
  return { open: true, tab };
}

/**
 * The pane toggle at the topbar's right end, like the file-tree toggle at its
 * left: it opens or closes the pane and leaves the tab as it was, so the pane
 * reopens on the tab you last used.
 */
export function togglePane(state: SidePaneState): SidePaneState {
  return { ...state, open: !state.open };
}

/**
 * The tab to show when `tab` is asked for but may not exist. Without a change
 * description to show (`prv <path>` viewing plain files) there is no Overview
 * tab, so Chat stands in.
 */
export function availableTab(tab: SideTab, hasOverview: boolean): SideTab {
  return tab === "overview" && !hasOverview ? "chat" : tab;
}

const AUTO_OPEN_KEY = "prv:overviewAutoOpen";

/**
 * Whether the pane should open on the Overview tab when a page load finds a
 * description. On by default, so a reviewer meets the aim first; closing the
 * pane while it shows the Overview turns it off, and opening the Overview
 * again turns it back on.
 */
export function readOverviewAutoOpen(): boolean {
  try {
    return window.localStorage.getItem(AUTO_OPEN_KEY) !== "0";
  } catch {
    return true;
  }
}

export function writeOverviewAutoOpen(on: boolean): void {
  try {
    if (on) window.localStorage.removeItem(AUTO_OPEN_KEY);
    else window.localStorage.setItem(AUTO_OPEN_KEY, "0");
  } catch {
    /* localStorage unavailable; the default applies next load */
  }
}

/** How long the Overview strip's one-line summary may get before it is cut. */
export const SUMMARY_MAX = 140;

/**
 * One line that says what a description is about, for the Overview strip
 * above the diff: the first line of prose, with Markdown marks removed.
 * Headings (`## Aim`), code fences and diagram source are skipped, because
 * template headings name a section, not the change. A description with no
 * prose falls back to its first heading. Long lines are cut with an ellipsis.
 */
export function descriptionSummary(markdown: string): string {
  let firstHeading = "";
  let inFence = false;
  for (const raw of markdown.split("\n")) {
    const line = raw.trim();
    if (line.startsWith("```") || line.startsWith("~~~")) {
      inFence = !inFence;
      continue;
    }
    if (inFence || line === "") continue;
    const heading = /^#{1,6}\s+(.*)$/.exec(line);
    if (heading) {
      if (!firstHeading) firstHeading = plain(heading[1] ?? "");
      continue;
    }
    // Table rows and horizontal rules are not prose.
    if (line.startsWith("|") || /^[-*_]{3,}$/.test(line)) continue;
    const text = plain(line.replace(/^(>\s*|[-*+]\s+|\d+[.)]\s+)/, ""));
    if (text) return clip(text);
  }
  return clip(firstHeading);
}

/** Drop inline Markdown: links keep their text, emphasis and code marks go. */
function plain(text: string): string {
  return text
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/[*_`~]+/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function clip(text: string): string {
  return text.length <= SUMMARY_MAX ? text : `${text.slice(0, SUMMARY_MAX - 1).trimEnd()}…`;
}
