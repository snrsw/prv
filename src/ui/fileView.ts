/** The sidebar's view choice, kept in the browser. */

/** Tree: by directory. Deps: by import between files. Calls: by call between functions. */
export type FileView = "tree" | "deps" | "calls";
/** How Deps and Calls draw their links: boxes and arrows, or an indented tree. */
export type LinkMode = "graph" | "tree";
export type LinkView = Exclude<FileView, "tree">;

const FILE_VIEW_KEY = "prv:fileView";
const MODE_KEY: Record<LinkView, string> = { deps: "prv:depsMode", calls: "prv:callsMode" };
/** Deps opens as the indented list it was before it had a graph; Calls as its graph. */
const DEFAULT_MODE: Record<LinkView, LinkMode> = { deps: "tree", calls: "graph" };

/** The stored view; the old separate Graph view is now Deps. Pure. */
export function parseFileView(stored: string | null): FileView {
  return stored === "deps" || stored === "graph" ? "deps" : stored === "calls" ? "calls" : "tree";
}

/** The stored mode of `view`; with none, Deps follows an old stored Graph view. Pure. */
export function parseLinkMode(
  view: LinkView,
  stored: string | null,
  storedView: string | null,
): LinkMode {
  if (stored === "graph" || stored === "tree") return stored;
  if (view === "deps" && storedView === "graph") return "graph";
  return DEFAULT_MODE[view];
}

export function readFileView(): FileView {
  return parseFileView(read(FILE_VIEW_KEY));
}

export function writeFileView(view: FileView): void {
  write(FILE_VIEW_KEY, view);
}

export function readLinkMode(view: LinkView): LinkMode {
  return parseLinkMode(view, read(MODE_KEY[view]), read(FILE_VIEW_KEY));
}

export function writeLinkMode(view: LinkView, mode: LinkMode): void {
  write(MODE_KEY[view], mode);
}

function read(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function write(key: string, value: string): void {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    /* localStorage unavailable; the choice lasts for this page only */
  }
}
