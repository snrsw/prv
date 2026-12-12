/**
 * The right-hand side pane holds up to three tabs: Overview (the change
 * description), Chat, and Symbol (definitions and references of a clicked
 * name). Pure state rules live here so they can be unit-tested; App owns the
 * state itself.
 */

export type SideTab = "overview" | "chat" | "symbol";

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
 * tab, so Chat stands in. The Symbol tab exists once a name has been clicked.
 */
export function availableTab(tab: SideTab, hasOverview: boolean, hasSymbol = false): SideTab {
  if (tab === "symbol" && !hasSymbol) return hasOverview ? "overview" : "chat";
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
