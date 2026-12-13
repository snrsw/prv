import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { FileTree } from "./components/FileTree";
import { ChatPanel } from "./components/ChatPanel";
import { DiffPanel } from "./components/DiffPanel";
import { BatchPanel } from "./components/BatchPanel";
import { DiffStat } from "./components/DiffStat";
import { ModePicker } from "./components/ModePicker";
import { OverviewPane } from "./components/OverviewPanel";
import { SidePane } from "./components/SidePane";
import {
  availableTab,
  readOverviewAutoOpen,
  togglePane,
  toggleSideTab,
  writeOverviewAutoOpen,
  type SidePaneState,
  type SideTab,
} from "./sidePane";
import { SymbolPane, type SymbolView } from "./components/SymbolPane";
import { isMarkdownPath } from "./markdown";
import { symbolAtClick } from "./symbolClick";
import { findLineRow, jumpTarget, rankDefinitions, revealRow } from "./symbolNav";
import { prefetchSymbol, useSymbol } from "./useSymbol";
import type { SymbolHit } from "../shared/symbols";
import { ReviewPanel } from "./components/ReviewPanel";
import { ShortcutHelp } from "./components/ShortcutHelp";
import { ChatIcon, RefreshIcon, SparkleIcon } from "./components/icons";
import { findingsToComments } from "../review/transform";
import { encodeMode } from "../shared/modeQuery";
import type { ReviewSeverity } from "../shared/comments";
import { isClearableReviewComment } from "../shared/review";
import type { LensId, ReviewFinding } from "../shared/review";
import type { BatchResult } from "../shared/batch";
import type { Comment } from "../shared/comments";
import { applyBatchResults, pendingComments } from "./batchComments";
import { documentOrder, findingPositions, nextCommentTarget } from "./commentNav";
import { FindingNavContext, type FindingNav } from "./findingNav";
import { buildPathIndex, LineRefContext, type LineRef, type LineRefs } from "./lineRefs";
import { groupCommentsByFile, NO_COMMENTS } from "./commentsByFile";
import { isTypingTarget, shortcutFor } from "./keys";
import { drawerWidth, useLayout } from "./layout";
import { isOpenFinding, openCommentsByFile, openFindingsBySeverity, viewedCount } from "./progress";
import { titleFor } from "./title";
import { sumTotals } from "./totals";
import { useComments } from "./useComments";
import { useFileUiState } from "./useFileUiState";
import type { FileUi } from "./useFileUiState";
import { useResizablePanel } from "./useResizablePanel";
import type { ResizablePanel } from "./useResizablePanel";
import { useBatch } from "./useBatch";
import { useDescription } from "./useDescription";
import { useReview } from "./useReview";
import type { DiffOutputFormat, FileDiff, ServerMode } from "./types";

const DIFF_OUTPUT_FORMAT_KEY = "prv:diffOutputFormat";

function readStoredDiffOutputFormat(): DiffOutputFormat {
  try {
    return window.localStorage.getItem(DIFF_OUTPUT_FORMAT_KEY) === "split" ? "split" : "unified";
  } catch {
    return "unified";
  }
}

type ServerConfig = { mode: ServerMode | null };

/** Stable default so an untouched card gets the same props object each render. */
const EMPTY_UI: FileUi = {};

/**
 * A tree click keeps scroll-spy quiet while the smooth scroll it starts is in
 * flight, so the cards flying past cannot flip the selection. The scroll's
 * `scrollend` lifts the mute (after a short settle, since the final scroll
 * event's frame is still pending); this cap covers browsers without it and
 * clicks that scroll nowhere.
 */
const SPY_MUTE_MS = 1000;
const SPY_SETTLE_MS = 100;

/** How long a click on a name waits for a second click (a double-click selects instead). */
const SYMBOL_CLICK_DELAY_MS = 200;

/** How long a jumped-to finding stays highlighted. */
const FINDING_FOCUS_MS = 1200;

/** Frames to wait for a thread that was hidden (collapsed / viewed card) to render. */
const THREAD_RENDER_FRAMES = 10;

/** Viewport width a side panel must leave to the diff column when resized (#60). */
const PANEL_RESERVE_PX = 320;

function pathToAnchor(path: string): string {
  return "file-" + path;
}

function buildDiffUrl(mode: ServerMode | null, path = "/api/diff"): string {
  if (!mode) return path;
  const url = new URL(path, window.location.origin);
  encodeMode(mode, url.searchParams);
  return url.pathname + url.search;
}

function sameMode(a: ServerMode | null, b: ServerMode | null): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

/** The top-most file card on screen and where its top edge sits in the viewport. */
type ScrollAnchor = { path: string; top: number };

function captureScrollAnchor(): ScrollAnchor | null {
  for (const card of document.querySelectorAll<HTMLElement>(".file-card[data-path]")) {
    const top = card.getBoundingClientRect().top;
    if (top + card.offsetHeight > 0) return { path: card.dataset.path!, top };
  }
  return null;
}

/** Scroll so the anchored card sits where it was before the diff was swapped. */
function restoreScrollAnchor(anchor: ScrollAnchor): void {
  const card = document.getElementById(pathToAnchor(anchor.path));
  if (!card) return;
  const delta = card.getBoundingClientRect().top - anchor.top;
  if (delta !== 0) window.scrollBy(0, delta);
}

/**
 * The card the reader is "in": the one straddling a line just under the
 * sticky topbar (where a clicked card comes to rest, so the spy agrees with
 * the click once the scroll settles). In the gap between two cards the one
 * above still counts; above the first card (the review panel) the first one.
 */
function cardAtSpyLine(): string | null {
  const bar = document.querySelector<HTMLElement>(".topbar");
  const line = (bar?.offsetHeight ?? 0) + 8;
  const cards = document.querySelectorAll<HTMLElement>(".file-card[data-path]");
  let above: string | null = null;
  for (const card of cards) {
    const rect = card.getBoundingClientRect();
    if (rect.top > line) break; // cards are in document order
    above = card.dataset.path!;
    if (rect.bottom > line) return above;
  }
  return above ?? cards[0]?.dataset.path ?? null;
}

/** The rendered thread for a comment, when it is on screen (not in a hidden card body). */
function visibleThread(id: string): HTMLElement | null {
  const el = document.querySelector<HTMLElement>(
    `.prv-thread[data-comment-id="${CSS.escape(id)}"]`,
  );
  return el && el.offsetParent !== null ? el : null;
}

export function App() {
  const [mode, setMode] = useState<ServerMode | null>(null);
  const [bootstrapped, setBootstrapped] = useState(false);
  // `files` is null only until the first diff arrives; a reload keeps the
  // previous list on screen (so every card stays mounted) until the new one
  // lands, and `loading` is what the topbar shows in the meantime.
  const [files, setFiles] = useState<FileDiff[] | null>(null);
  const [loading, setLoading] = useState(false);
  // The comparison `files` came from. A fetch that fails leaves it alone, and
  // the picker is reverted to it (#50) so it never rests on a broken ref.
  const [loadedMode, setLoadedMode] = useState<{ mode: ServerMode | null } | null>(null);
  const loadedModeRef = useRef(loadedMode);
  // Set when the mode was just reverted: that fetch must keep the error banner
  // and, should it fail too, must not revert again (there is nowhere to go).
  const revertRef = useRef(false);
  const scrollAnchorRef = useRef<ScrollAnchor | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [activePath, setActivePath] = useState<string | null>(null);
  // Scroll-spy stays quiet until this time after a tree click (see SPY_MUTE_MS).
  const spyMutedUntilRef = useRef(0);
  // The finding ↑/↓ step from, and the one flashing after a jump.
  const [currentFindingId, setCurrentFindingId] = useState<string | null>(null);
  const [focusedCommentId, setFocusedCommentId] = useState<string | null>(null);
  const focusTimerRef = useRef(0);
  const [reloadKey, setReloadKey] = useState(0);
  // Below the breakpoint (#60) both side panels are overlay drawers: closed
  // to start with, one at a time, dismissed by their scrim or a tree click.
  const layout = useLayout();
  const compact = layout === "compact";
  const [sidebarOpen, setSidebarOpen] = useState(!compact);
  // The right-hand pane: Overview and Chat tabs (sidePane.ts has the rules).
  const [side, setSide] = useState<SidePaneState>({ open: false, tab: "chat" });
  const sideOpen = side.open;
  // The name last clicked in the code (#108), shown in the Symbol tab.
  const [symbolView, setSymbolView] = useState<SymbolView | null>(null);
  const hasSymbol = symbolView !== null;
  // Set once the reader opens, closes or switches the pane; after that the
  // Overview no longer opens itself when a description turns up.
  const sideTouchedRef = useRef(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [batchOpen, setBatchOpen] = useState(false);
  const [batchInstructions, setBatchInstructions] = useState("");
  // Bumped by the `f` shortcut; the sidebar filter takes focus once it is rendered.
  const [filterFocusTick, setFilterFocusTick] = useState(0);
  // The drawers are capped by CSS, so the viewport clamp only applies while
  // the panels sit inline (and the resizers, their only other source, exist).
  const viewportReserve = compact ? 0 : PANEL_RESERVE_PX;
  const sidebarResize = useResizablePanel({
    storageKey: "prv:sidebarWidth",
    defaultWidth: 296,
    minWidth: 180,
    maxWidth: 640,
    viewportReserve,
    side: "left",
  });
  const chatResize = useResizablePanel({
    storageKey: "prv:chatWidth",
    defaultWidth: 380,
    minWidth: 280,
    maxWidth: 800,
    viewportReserve,
    side: "right",
  });

  // Crossing the breakpoint resets the panels to that layout's default: the
  // tree comes back inline in wide mode, the drawers start closed in compact.
  // Toggles after that are the user's and are kept.
  useEffect(() => {
    setSidebarOpen(!compact);
    if (compact) setSide((s) => ({ ...s, open: false }));
  }, [compact]);

  // Only one drawer fits at a time: opening one closes the other.
  const toggleSidebar = useCallback(
    (open = !sidebarOpen) => {
      setSidebarOpen(open);
      if (open && compact) setSide((s) => ({ ...s, open: false }));
    },
    [sidebarOpen, compact],
  );
  // `prv <path>` on plain files has no change description, so no Overview tab.
  const hasOverview = mode?.kind !== "files";
  const sideTab = availableTab(side.tab, hasOverview, hasSymbol);
  /** Apply a pane change the reader asked for, remembering an Overview close. */
  const applySide = useCallback(
    (next: SidePaneState) => {
      sideTouchedRef.current = true;
      if (next.open && next.tab === "overview") writeOverviewAutoOpen(true);
      if (!next.open && side.open && sideTab === "overview") writeOverviewAutoOpen(false);
      setSide(next);
      if (next.open && compact) setSidebarOpen(false);
    },
    [side.open, sideTab, compact],
  );
  const toggleSide = useCallback(
    (tab: SideTab) =>
      applySide(
        toggleSideTab({ open: side.open, tab: sideTab }, availableTab(tab, hasOverview, hasSymbol)),
      ),
    [applySide, side.open, sideTab, hasOverview, hasSymbol],
  );
  const toggleChat = useCallback(() => toggleSide("chat"), [toggleSide]);
  const toggleOverview = useCallback(() => toggleSide("overview"), [toggleSide]);
  const [diffOutputFormat, setDiffOutputFormat] = useState<DiffOutputFormat>(
    readStoredDiffOutputFormat,
  );
  const {
    comments,
    addComment,
    updateComment,
    removeComment,
    removeWhere,
    mutateAll,
    lastRemoved,
    undoRemove,
    dismissRemoved,
  } = useComments(bootstrapped);
  const refreshDiff = useCallback(() => setReloadKey((k) => k + 1), []);
  // The change description is re-read on every refresh (and on tab focus), so
  // one written by `prv describe` while prv is open shows up.
  const description = useDescription(bootstrapped, reloadKey);
  const { generate: generateDescription } = description;
  const startDescribe = useCallback(
    (instructions: string) => {
      const params = new URLSearchParams();
      if (mode) encodeMode(mode, params);
      // An empty query → the server's default mode.
      generateDescription(params.toString(), instructions);
    },
    [mode, generateDescription],
  );
  const chatShowing = sideOpen && sideTab === "chat";
  // A reviewer meets the aim first: the first time this page load finds a
  // description, open the Overview tab, unless the reader has already used
  // the pane or closed the Overview last time (see readOverviewAutoOpen).
  const hasDescription = description.description !== null;
  useEffect(() => {
    if (!hasDescription || !hasOverview || compact || sideTouchedRef.current) return;
    sideTouchedRef.current = true;
    if (readOverviewAutoOpen()) setSide({ open: true, tab: "overview" });
  }, [hasDescription, hasOverview, compact]);
  const filePaths = useMemo(() => files?.map((f) => f.path) ?? null, [files]);
  const [fileUi, setFileUi] = useFileUiState(loadedMode?.mode ?? null, filePaths);

  // Code navigation (#108): a click on a name looks it up, jumps to its
  // definition and lists its references in the Symbol tab.
  const changedPaths = useMemo(() => {
    const set = new Set<string>();
    for (const f of files ?? []) {
      set.add(f.path);
      if (f.oldPath) set.add(f.oldPath);
    }
    return set;
  }, [files]);
  // `files` is a new array on every reload: lookups then read the files afresh.
  const symbolState = useSymbol(mode, symbolView?.name ?? null, symbolView?.side ?? "new", files);
  const fileUiRef = useRef(fileUi);
  fileUiRef.current = fileUi;

  /** Bring `line` of `path` (as named on `side`) into view; false when the file is not a card here. */
  const revealLine = useCallback(
    (path: string, side: "new" | "old", line: number): boolean => {
      const file = files?.find((f) => (side === "old" ? (f.oldPath ?? f.path) : f.path) === path);
      if (!file) return false;
      // The File view shows the new side, or the old side of a deleted file.
      const fileSide = file.status === "deleted" ? "old" : "new";
      const ui = fileUiRef.current[file.path];
      if (ui?.collapsed || (ui?.view === "file" && side !== fileSide)) {
        setFileUi(file.path, { collapsed: false, view: side === fileSide ? ui?.view : "diff" });
      }
      spyMutedUntilRef.current = performance.now() + SPY_MUTE_MS;
      let switched = false;
      let frames = 0;
      const attempt = () => {
        const card = document.getElementById(pathToAnchor(file.path));
        const row = card ? findLineRow(card, side, line) : null;
        if (row) return revealRow(row);
        // The diff is drawn but leaves this line out: show the whole file.
        const diffDrawn = card?.querySelector(".d2h-code-linenumber, .d2h-code-side-linenumber");
        if (!switched && diffDrawn && side === fileSide) {
          switched = true;
          setFileUi(file.path, {
            collapsed: false,
            view: "file",
            ...(isMarkdownPath(file.path) ? { mdView: "source" as const } : {}),
          });
        }
        // The File view loads its text from the server; give it a moment.
        if (++frames < 120) window.requestAnimationFrame(attempt);
        else card?.scrollIntoView({ block: "start" });
      };
      attempt();
      return true;
    },
    [files, setFileUi],
  );

  // A double-click selects a word; only a single click looks one up. The
  // lookup starts at once and is shown once a second click can't follow.
  const pendingJumpRef = useRef(false);
  const clickTimerRef = useRef(0);
  const symbolClickRef = useRef<(e: MouseEvent) => void>(() => {});
  symbolClickRef.current = (e: MouseEvent) => {
    window.clearTimeout(clickTimerRef.current);
    if (e.detail > 1) return;
    const q = symbolAtClick(e);
    if (!q) return;
    prefetchSymbol(mode, q.name, q.side, files);
    const file = files?.find((f) => f.path === q.cardPath);
    const originPath = q.side === "old" ? (file?.oldPath ?? q.cardPath) : q.cardPath;
    clickTimerRef.current = window.setTimeout(() => {
      pendingJumpRef.current = true;
      setSymbolView({
        name: q.name,
        side: q.side,
        origin: { path: originPath, line: q.line },
        peek: null,
      });
      // A drawer would cover the jump; compact layouts open it only when needed.
      if (!compact) applySide({ open: true, tab: "symbol" });
    }, SYMBOL_CLICK_DELAY_MS);
  };
  useEffect(() => {
    const onClick = (e: MouseEvent) => symbolClickRef.current(e);
    document.addEventListener("click", onClick);
    return () => {
      document.removeEventListener("click", onClick);
      window.clearTimeout(clickTimerRef.current);
    };
  }, []);

  // Once the lookup is in, jump to the definition (or unfold it in the pane
  // when its file is not on the page).
  useEffect(() => {
    if (!symbolView || symbolState?.kind !== "ready" || !pendingJumpRef.current) return;
    pendingJumpRef.current = false;
    const ranked = rankDefinitions(symbolState.result.definitions, symbolView.origin, changedPaths);
    const target = jumpTarget(ranked, symbolView.origin);
    if (target && revealLine(target.path, symbolView.side, target.line)) return;
    if (target) setSymbolView((v) => v && { ...v, peek: target });
    if (compact) applySide({ open: true, tab: "symbol" });
  }, [symbolView, symbolState, changedPaths, revealLine, compact, applySide]);

  const openSymbolHit = useCallback(
    (hit: SymbolHit): boolean => {
      if (!symbolView || !revealLine(hit.path, symbolView.side, hit.line)) return false;
      if (compact) applySide({ ...side, open: false });
      return true;
    },
    [symbolView, revealLine, compact, applySide, side],
  );
  // A box in the sidebar's Calls view: jump to that function.
  const selectLine = useCallback(
    (path: string, line: number) => {
      setActivePath(path);
      // The drawer covers the card it just selected; get out of the way.
      if (compact) setSidebarOpen(false);
      revealLine(path, "new", line);
    },
    [revealLine, compact],
  );
  const peekSymbolHit = useCallback(
    (hit: SymbolHit | null) => setSymbolView((v) => v && { ...v, peek: hit }),
    [],
  );

  // A `path:line` in the Overview or an agent reply jumps to that line.
  // The handler reads the latest state through a ref, so the context (and the
  // links built from it) only change when the files do.
  const revealLineRefRef = useRef<(ref: LineRef) => void>(() => {});
  revealLineRefRef.current = (ref: LineRef) => {
    if (!revealLine(ref.path, ref.side, ref.line)) return;
    // An old path names a renamed file's card by its new path.
    const card = files?.find((f) => f.path === ref.path || f.oldPath === ref.path);
    if (card) setActivePath(card.path);
    // The drawer covers the line it just revealed; get out of the way.
    if (compact) applySide({ ...side, open: false });
  };
  const lineRefs = useMemo<LineRefs | null>(
    () =>
      files && files.length > 0
        ? { index: buildPathIndex(files), reveal: (ref) => revealLineRefRef.current(ref) }
        : null,
    [files],
  );

  // Findings anchor against the diff snapshot taken when Review was pressed,
  // so a mid-run refresh or mode switch can't shear the anchors (worst case
  // they render as orphaned, exactly like hand-made comments).
  const reviewFilesRef = useRef<FileDiff[]>([]);
  const handleFindings = useCallback(
    (lens: LensId, findings: ReviewFinding[], runId: string) => {
      const result = findingsToComments({
        findings,
        files: reviewFilesRef.current,
        runId,
        lens,
      });
      result.comments.forEach(addComment);
    },
    [addComment],
  );
  const review = useReview(handleFindings);
  const { start: startReviewRun, running: reviewRunning } = review;

  const startReview = useCallback(() => {
    if (reviewRunning) return;
    reviewFilesRef.current = files ?? [];
    const params = new URLSearchParams();
    if (mode) encodeMode(mode, params);
    startReviewRun(params.toString()); // empty query → the server's default mode
  }, [reviewRunning, files, mode, startReviewRun]);

  // "Finish review": every thread still waiting for the agent goes out in one
  // apply-mode turn. The list is snapshotted when Send is pressed — folding the
  // results in resolves those threads, so `pending` empties under the card
  // while the run is still on screen.
  const pending = useMemo(() => pendingComments(comments), [comments]);
  const batchSentRef = useRef<Comment[]>([]);
  const handleBatchResults = useCallback(
    (results: BatchResult[]) => mutateAll((prev) => applyBatchResults(prev, results)),
    [mutateAll],
  );
  const batch = useBatch(handleBatchResults, refreshDiff);
  const { start: startBatchRun, stop: stopBatch, clear: clearBatch, running: batchRunning } = batch;

  const startBatch = useCallback(() => {
    if (batchRunning || pending.length === 0) return;
    batchSentRef.current = pending;
    startBatchRun(pending, batchInstructions);
  }, [batchRunning, pending, batchInstructions, startBatchRun]);

  // Closing only dismisses the card; a run still in flight keeps going (and
  // still folds its results in) until Stop.
  const closeBatch = useCallback(() => {
    setBatchOpen(false);
    clearBatch();
  }, [clearBatch]);

  const hasAgentComments = comments.some((c) => c.source === "review");
  const clearableCount = comments.filter(isClearableReviewComment).length;
  const openAgentCount = comments.filter(isOpenFinding).length;
  const bySeverity = useMemo(() => openFindingsBySeverity(comments), [comments]);
  const openByFile = useMemo(() => openCommentsByFile(comments), [comments]);
  const openTotal = useMemo(
    () => Object.values(openByFile).reduce((a, b) => a + b, 0),
    [openByFile],
  );
  const viewedTotal = useMemo(
    () => (filePaths ? viewedCount(filePaths, fileUi) : 0),
    [filePaths, fileUi],
  );
  const clearAgentComments = useCallback(
    () => removeWhere(isClearableReviewComment),
    [removeWhere],
  );

  useEffect(() => {
    try {
      window.localStorage.setItem(DIFF_OUTPUT_FORMAT_KEY, diffOutputFormat);
    } catch {
      /* localStorage unavailable; ignore */
    }
  }, [diffOutputFormat]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const cfg = (await fetch("/api/config").then((r) => r.json())) as ServerConfig;
      if (cancelled) return;
      setMode(cfg.mode);
      setBootstrapped(true);
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!bootstrapped) return;
    let cancelled = false;
    const isRevert = revertRef.current;
    revertRef.current = false;
    setLoading(true);
    // A revert re-fetches the last good mode; the banner explaining why stays up.
    if (!isRevert) setError(null);
    (async () => {
      try {
        const res = await fetch(buildDiffUrl(mode));
        if (!res.ok) {
          // The server answers a bad mode (unknown ref, …) with `{ error }`.
          const body = (await res.json().catch(() => null)) as { error?: string } | null;
          throw new Error(body?.error ?? `HTTP ${res.status}`);
        }
        const data = (await res.json()) as FileDiff[];
        if (cancelled) return;
        scrollAnchorRef.current = captureScrollAnchor();
        setFiles(data);
        if (!loadedModeRef.current || !sameMode(loadedModeRef.current.mode, mode)) {
          loadedModeRef.current = { mode };
          setLoadedMode(loadedModeRef.current);
        }
        setActivePath((prev) =>
          prev !== null && data.some((f) => f.path === prev) ? prev : (data[0]?.path ?? null),
        );
      } catch (e) {
        if (cancelled) return;
        setError(e instanceof Error ? e.message : String(e));
        // Fall back to the mode that last loaded, once: if that fails as well
        // there is nothing better to show, so just leave the error up.
        const good = loadedModeRef.current;
        if (!isRevert && good && !sameMode(good.mode, mode)) {
          revertRef.current = true;
          setMode(good.mode);
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [bootstrapped, mode, reloadKey]);

  // The tab is named after the comparison that actually loaded (#62), so a
  // rejected ref (reverted, see above) never gets into the title.
  useEffect(() => {
    document.title = titleFor(loadedMode?.mode ?? null);
  }, [loadedMode]);

  // The cards stay mounted across a reload, but diff2html rebuilds their DOM
  // from the new diff (a child effect, so it has already run here); keep the
  // card that was at the top of the viewport where it was. Deferred a frame
  // so the expander rows the cards inject on their next render are counted.
  useEffect(() => {
    const anchor = scrollAnchorRef.current;
    if (!anchor) return;
    scrollAnchorRef.current = null;
    const id = window.requestAnimationFrame(() => restoreScrollAnchor(anchor));
    return () => window.cancelAnimationFrame(id);
  }, [files]);

  const totals = useMemo(() => (files ? sumTotals(files) : { adds: 0, dels: 0 }), [files]);

  // One stable array per file, so a memoized card re-renders (and re-anchors
  // its threads) only when its own comments change, not on every App render.
  const commentsByFileRef = useRef(new Map<string, Comment[]>());
  const commentsByFile = useMemo(() => {
    commentsByFileRef.current = groupCommentsByFile(comments, commentsByFileRef.current);
    return commentsByFileRef.current;
  }, [comments]);

  const onSelect = useCallback(
    (path: string) => {
      setActivePath(path);
      // The drawer covers the card it just selected; get out of the way.
      if (compact) setSidebarOpen(false);
      spyMutedUntilRef.current = performance.now() + SPY_MUTE_MS;
      document
        .getElementById(pathToAnchor(path))
        ?.scrollIntoView({ behavior: "smooth", block: "start" });
    },
    [compact],
  );

  // Scroll-spy (#55): the tree selection follows the viewport. One
  // evaluation per frame at most; a tree click mutes it while its smooth
  // scroll is in flight so the clicked row is never overridden mid-way.
  useEffect(() => {
    let frame = 0;
    const update = () => {
      frame = 0;
      if (performance.now() < spyMutedUntilRef.current) return;
      const path = cardAtSpyLine();
      if (path) setActivePath((prev) => (prev === path ? prev : path));
    };
    const schedule = () => {
      if (!frame) frame = window.requestAnimationFrame(update);
    };
    // Only ever shortens the mute: a scrollend while unmuted keeps it at 0.
    const settle = () => {
      spyMutedUntilRef.current = Math.min(
        spyMutedUntilRef.current,
        performance.now() + SPY_SETTLE_MS,
      );
    };
    window.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("scrollend", settle);
    window.addEventListener("resize", schedule);
    return () => {
      window.removeEventListener("scroll", schedule);
      window.removeEventListener("scrollend", settle);
      window.removeEventListener("resize", schedule);
      if (frame) window.cancelAnimationFrame(frame);
    };
  }, []);

  useEffect(() => () => window.clearTimeout(focusTimerRef.current), []);

  // Open review comments in reading order. The DOM is the authority for
  // threads that are rendered (relocation may reorder them within a card);
  // the pure helper slots in the ones hidden by a collapsed card.
  const findingOrder = useCallback((): string[] => {
    const domIds = Array.from(
      document.querySelectorAll<HTMLElement>(".prv-thread[data-comment-id]"),
      (el) => el.dataset.commentId!,
    );
    return documentOrder(filePaths ?? [], comments.filter(isOpenFinding), domIds);
  }, [filePaths, comments]);

  // Scroll a thread to the centre once it is on screen. A thread in a
  // collapsed, viewed or File-view card is not rendered until the card's
  // UI state changes and its diff is rebuilt, so retry over a few frames.
  const scrollToThread = useCallback((id: string, attempts = THREAD_RENDER_FRAMES) => {
    const el = visibleThread(id);
    if (el) {
      el.scrollIntoView({ block: "center" });
      return;
    }
    if (attempts > 0) window.requestAnimationFrame(() => scrollToThread(id, attempts - 1));
  }, []);

  const focusComment = useCallback(
    (id: string) => {
      const comment = comments.find((c) => c.id === id);
      if (!comment) return;
      const ui = fileUi[comment.file];
      if (ui?.collapsed || ui?.viewed || ui?.view === "file") {
        setFileUi(comment.file, { collapsed: false, viewed: false, view: "diff" });
      }
      setCurrentFindingId(id);
      setFocusedCommentId(id);
      window.clearTimeout(focusTimerRef.current);
      focusTimerRef.current = window.setTimeout(() => setFocusedCommentId(null), FINDING_FOCUS_MS);
      scrollToThread(id);
    },
    [comments, fileUi, setFileUi, scrollToThread],
  );

  // The ↑ n/total ↓ control on each open finding's thread. Steps follow the
  // DOM order (relocated threads sit where they are drawn), so the labels
  // must too. Threads are drawn late — after a card's diff renders, from its
  // effects — so the order is re-read a frame after any finding's thread
  // mounts (`refresh`), and kept until it actually changes.
  const [domFindingOrder, setDomFindingOrder] = useState<string[] | null>(null);
  const findingOrderRef = useRef(findingOrder);
  findingOrderRef.current = findingOrder;
  const refreshFrameRef = useRef(0);
  const refreshFindingOrder = useCallback(() => {
    window.cancelAnimationFrame(refreshFrameRef.current);
    refreshFrameRef.current = window.requestAnimationFrame(() => {
      const next = findingOrderRef.current();
      setDomFindingOrder((prev) =>
        prev && prev.length === next.length && prev.every((id, i) => id === next[i]) ? prev : next,
      );
    });
  }, []);
  useEffect(() => {
    refreshFindingOrder();
  }, [refreshFindingOrder, findingOrder, fileUi, diffOutputFormat]);
  useEffect(() => () => window.cancelAnimationFrame(refreshFrameRef.current), []);
  const findingNav = useMemo<FindingNav>(() => {
    const positions = findingPositions(
      domFindingOrder ?? documentOrder(filePaths ?? [], comments.filter(isOpenFinding), []),
    );
    return {
      position: (id) => positions.get(id),
      refresh: refreshFindingOrder,
      step: (fromId, direction) => {
        const target = nextCommentTarget(findingOrder(), fromId, direction);
        if (target) focusComment(target);
      },
    };
  }, [domFindingOrder, filePaths, comments, findingOrder, focusComment, refreshFindingOrder]);

  // Step to the next / previous open finding across files (wrapping). Kept
  // as a callback so a keyboard shortcut can reuse it later.
  const jumpToComment = useCallback(
    (direction: 1 | -1) => {
      const target = nextCommentTarget(findingOrder(), currentFindingId, direction);
      if (target) focusComment(target);
    },
    [findingOrder, currentFindingId, focusComment],
  );

  // Global shortcuts (#56). Single unmodified keys, so a keydown in a text
  // field, an IME composition or a browser chord is never one (see keys.ts).
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (isTypingTarget(e.target instanceof HTMLElement ? e.target : null)) return;
      if (e.key === "Escape" && helpOpen) {
        setHelpOpen(false);
        return;
      }
      if (e.key === "Escape" && compact && (sidebarOpen || sideOpen)) {
        setSidebarOpen(false);
        setSide((s) => ({ ...s, open: false }));
        return;
      }
      const action = shortcutFor(e);
      if (!action) return;
      e.preventDefault();
      switch (action) {
        case "nextFile":
        case "prevFile": {
          // Same wrap-around stepping as the findings, over the file list.
          const path = filePaths
            ? nextCommentTarget(filePaths, activePath, action === "nextFile" ? 1 : -1)
            : null;
          if (path) onSelect(path);
          return;
        }
        case "nextFinding":
          return jumpToComment(1);
        case "prevFinding":
          return jumpToComment(-1);
        case "toggleViewed":
          if (activePath) setFileUi(activePath, { viewed: !fileUi[activePath]?.viewed });
          return;
        case "toggleCollapsed":
          if (activePath) setFileUi(activePath, { collapsed: !fileUi[activePath]?.collapsed });
          return;
        case "focusFilter":
          toggleSidebar(true);
          setFilterFocusTick((t) => t + 1);
          return;
        case "toggleSidebar":
          return toggleSidebar();
        case "toggleChat":
          return toggleChat();
        case "toggleOverview":
          return hasOverview ? toggleOverview() : undefined;
        case "toggleHelp":
          return setHelpOpen((h) => !h);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    helpOpen,
    compact,
    sidebarOpen,
    sideOpen,
    hasOverview,
    toggleOverview,
    filePaths,
    activePath,
    onSelect,
    jumpToComment,
    fileUi,
    setFileUi,
    toggleSidebar,
    toggleChat,
  ]);

  // Runs after the render that opened the sidebar, so the input exists.
  useEffect(() => {
    if (filterFocusTick === 0) return;
    document.querySelector<HTMLInputElement>(".sidebar-search input")?.focus();
  }, [filterFocusTick]);

  const jumpToSeverity = useCallback(
    (severity: ReviewSeverity) => {
      const severityOf = new Map(comments.map((c) => [c.id, c.severity ?? "info"]));
      const target = findingOrder().find((id) => severityOf.get(id) === severity);
      if (target) focusComment(target);
    },
    [comments, findingOrder, focusComment],
  );

  // What Finish review would send: the run's count while one is in flight.
  const pendingCount = batchRunning ? (batch.run?.count ?? 0) : pending.length;

  return (
    <FindingNavContext.Provider value={findingNav}>
      <LineRefContext.Provider value={lineRefs}>
        <div className={"layout" + (compact ? " is-compact" : "")}>
          <header className="topbar">
            <div className="topbar-title">
              <button
                type="button"
                className="sidebar-toggle"
                aria-label={sidebarOpen ? "Hide file tree" : "Show file tree"}
                onClick={() => toggleSidebar()}
              >
                <SidebarIcon />
              </button>
              <span className="brand">prv</span>
              {mode?.kind === "git" && <ModePicker mode={mode} onChange={setMode} />}
              {mode?.kind === "files" && (
                <span className="mode-chip" title={mode.paths.join("\n")}>
                  {mode.paths.join(", ")}
                </span>
              )}
              {/* What is being compared sits next to the comparison, not among the actions. */}
              {files && (
                <span className="topbar-stats">
                  <span className="meta-item">
                    <strong>{files.length}</strong> {mode?.kind === "files" ? "files" : "changed"}
                  </span>
                  <span className="meta-item adds">+{totals.adds}</span>
                  <span className="meta-item dels">−{totals.dels}</span>
                  <DiffStat totals={totals} />
                  <span className="meta-item meta-progress" title="Files marked Viewed">
                    {viewedTotal}/{files.length} viewed
                  </span>
                  {openTotal > 0 && (
                    <span className="meta-item meta-progress" title="Open comments">
                      {openTotal} open
                    </span>
                  )}
                </span>
              )}
            </div>
            {/* Actions in groups: view · refresh · agent · submit · help. */}
            <div className="topbar-meta">
              <div className="mode-kind-toggle" role="tablist" aria-label="Diff layout">
                <button
                  type="button"
                  role="tab"
                  aria-selected={diffOutputFormat === "unified"}
                  className={diffOutputFormat === "unified" ? "is-active" : ""}
                  onClick={() => setDiffOutputFormat("unified")}
                >
                  Unified
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={diffOutputFormat === "split"}
                  className={diffOutputFormat === "split" ? "is-active" : ""}
                  onClick={() => setDiffOutputFormat("split")}
                >
                  Split
                </button>
              </div>
              <button
                type="button"
                className={"icon-btn" + (loading ? " is-spinning" : "")}
                disabled={loading}
                aria-label={loading ? "Refreshing diff" : "Refresh diff"}
                title={loading ? "Refreshing…" : "Refresh diff"}
                onClick={refreshDiff}
              >
                <RefreshIcon />
              </button>
              <span className="topbar-divider" aria-hidden="true" />
              <button
                type="button"
                className={"refresh-btn" + (reviewRunning ? " is-active" : "")}
                title="Run the agent review lenses over this diff"
                disabled={!reviewRunning && (!files || files.length === 0)}
                onClick={reviewRunning ? review.stop : startReview}
              >
                <SparkleIcon />
                {reviewRunning
                  ? review.totalCount > 0
                    ? `Stop (${review.doneCount}/${review.totalCount})`
                    : "Stop"
                  : "Agent review"}
              </button>
              <button
                type="button"
                className={"refresh-btn" + (chatShowing ? " is-active" : "")}
                aria-pressed={chatShowing}
                title="Ask the agent about this diff"
                onClick={toggleChat}
              >
                <ChatIcon />
                Chat
              </button>
              <span className="topbar-divider" aria-hidden="true" />
              {/* The one primary action: send your pending comments. */}
              <button
                type="button"
                className={
                  "topbar-primary" +
                  (batchOpen || batchRunning ? " is-active" : "") +
                  (pendingCount > 0 ? " has-pending" : "")
                }
                aria-pressed={batchOpen}
                title="Send every pending comment to the agent in one turn"
                /* A run in flight keeps the button live even with nothing left
               pending, so a card closed mid-run can be reopened to stop it. */
                disabled={!batchOpen && !batchRunning && pending.length === 0}
                onClick={() => (batchOpen ? closeBatch() : setBatchOpen(true))}
              >
                Finish review
                {pendingCount > 0 && <span className="topbar-primary-count">{pendingCount}</span>}
              </button>
              <button
                type="button"
                className="help-btn"
                aria-label="Keyboard shortcuts"
                title="Keyboard shortcuts (?)"
                aria-pressed={helpOpen}
                onClick={() => setHelpOpen((h) => !h)}
              >
                ?
              </button>
              {/* The counterpart of the file-tree toggle at the left end: opens or
              closes the side pane on the tab last used. */}
              <button
                type="button"
                className="sidebar-toggle"
                aria-label={sideOpen ? "Hide side pane" : "Show side pane"}
                title={sideOpen ? "Hide side pane" : "Show side pane (Overview, Chat)"}
                aria-pressed={sideOpen}
                onClick={() => applySide(togglePane({ open: side.open, tab: sideTab }))}
              >
                <SidePaneIcon open={sideOpen} />
              </button>
            </div>
          </header>

          <div className="body">
            {compact && sidebarOpen && (
              <div
                className="drawer-scrim"
                aria-hidden="true"
                onClick={() => toggleSidebar(false)}
              />
            )}
            {sidebarOpen && (
              <>
                <aside
                  className={"sidebar" + (compact ? " is-drawer" : "")}
                  style={{
                    width: compact ? drawerWidth(sidebarResize.width) : sidebarResize.width,
                  }}
                >
                  {files === null ? (
                    <div className="sidebar-empty">loading…</div>
                  ) : files.length === 0 ? (
                    <div className="sidebar-empty">no changes</div>
                  ) : (
                    <FileTree
                      files={files}
                      depsUrl={buildDiffUrl(loadedMode?.mode ?? null, "/api/deps")}
                      callsUrl={buildDiffUrl(loadedMode?.mode ?? null, "/api/calls")}
                      onSelect={onSelect}
                      onSelectLine={selectLine}
                      activePath={activePath}
                      openByFile={openByFile}
                      ui={fileUi}
                    />
                  )}
                </aside>
                {!compact && <PanelResizer panel={sidebarResize} label="Resize file tree" />}
              </>
            )}

            <main className="main-col">
              {(review.run !== null || hasAgentComments) && (
                <ReviewPanel
                  run={review.run}
                  openAgentCount={openAgentCount}
                  bySeverity={bySeverity}
                  clearableCount={clearableCount}
                  onClear={clearAgentComments}
                  onJump={jumpToComment}
                  onJumpToSeverity={jumpToSeverity}
                />
              )}
              {batchOpen && (
                <BatchPanel
                  pending={batchRunning ? batchSentRef.current : pending}
                  run={batch.run}
                  instructions={batchInstructions}
                  onInstructionsChange={setBatchInstructions}
                  onSend={startBatch}
                  onStop={stopBatch}
                  onClose={closeBatch}
                  onJumpTo={focusComment}
                />
              )}
              {error && <div className="error">Error: {error}</div>}
              {files === null && !error && <div className="placeholder">loading…</div>}
              {files !== null && files.length === 0 && !error && (
                <div className="placeholder">No changes to review.</div>
              )}
              {files?.map((file) => (
                <DiffPanel
                  key={file.path}
                  file={file}
                  mode={mode}
                  anchorId={pathToAnchor(file.path)}
                  outputFormat={diffOutputFormat}
                  comments={commentsByFile.get(file.path) ?? NO_COMMENTS}
                  addComment={addComment}
                  updateComment={updateComment}
                  removeComment={removeComment}
                  onApplied={refreshDiff}
                  ui={fileUi[file.path] ?? EMPTY_UI}
                  setUi={setFileUi}
                  focusedCommentId={focusedCommentId}
                  batchRunning={batchRunning}
                />
              ))}
            </main>

            {sideOpen && !compact && <PanelResizer panel={chatResize} label="Resize side pane" />}
            {compact && sideOpen && (
              <div
                className="drawer-scrim"
                aria-hidden="true"
                onClick={() => applySide({ ...side, open: false })}
              />
            )}
            <SidePane
              open={sideOpen}
              tab={sideTab}
              onTab={(tab) => applySide({ open: true, tab })}
              width={chatResize.width}
              drawer={compact}
              overview={
                hasOverview ? (
                  <OverviewPane
                    description={description.description}
                    run={description.run}
                    saveError={description.saveError}
                    canGenerate={files !== null && files.length > 0}
                    onGenerate={startDescribe}
                    onStop={description.stop}
                    onDismissRun={description.dismissRun}
                    onSave={description.save}
                  />
                ) : null
              }
              chat={<ChatPanel files={files} />}
              symbol={
                symbolView && symbolState ? (
                  <SymbolPane
                    view={symbolView}
                    state={symbolState}
                    mode={mode}
                    changed={changedPaths}
                    onOpen={openSymbolHit}
                    onPeek={peekSymbolHit}
                  />
                ) : null
              }
            />
          </div>

          {helpOpen && <ShortcutHelp onClose={() => setHelpOpen(false)} />}

          {lastRemoved && (
            <div className="undo-toast" role="status">
              <span>Comment deleted</span>
              <button type="button" className="undo-toast-btn" onClick={undoRemove}>
                Undo
              </button>
              <button
                type="button"
                className="undo-toast-dismiss"
                aria-label="Dismiss"
                onClick={dismissRemoved}
              >
                ×
              </button>
            </div>
          )}
        </div>
      </LineRefContext.Provider>
    </FindingNavContext.Provider>
  );
}

function PanelResizer({ panel, label }: { panel: ResizablePanel; label: string }) {
  return (
    <div
      className={"panel-resizer" + (panel.dragging ? " is-dragging" : "")}
      role="separator"
      aria-orientation="vertical"
      aria-label={label}
      tabIndex={0}
      {...panel.resizerProps}
    />
  );
}

/**
 * The side-pane toggle: a window with its right column ruled off, and an
 * arrow saying what a click does — pointing in (←) to open the pane, out (→)
 * to close it. Distinct from the file tree's SidebarIcon on purpose.
 */
function SidePaneIcon({ open }: { open: boolean }) {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <rect x="1.75" y="2.25" width="12.5" height="11.5" rx="2" />
      <path d="M10.25 2.25v11.5" />
      <path d={open ? "M5 6.25 6.75 8 5 9.75" : "M6.75 6.25 5 8l1.75 1.75"} />
    </svg>
  );
}

/**
 * The file-tree toggle: a small directory tree — a root folder with two
 * entries hanging off its trunk — drawn in the same stroke style as the
 * side-pane icon, so the pair reads as a set.
 */
function SidebarIcon() {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <rect x="1.75" y="1.75" width="5" height="3.5" rx="1" />
      <path d="M4.25 5.25v7.25h3.5M4.25 8.25h3.5" />
      <rect x="8.25" y="6.75" width="6" height="3" rx="1" />
      <rect x="8.25" y="11" width="6" height="3" rx="1" />
    </svg>
  );
}
