import { useEffect, useState } from "react";
import type { DepEdges } from "../deps/graph";
import type { FileDiff } from "./types";

export type FileView = "tree" | "deps" | "graph" | "calls";

const FILE_VIEW_KEY = "prv:fileView";

export function readFileView(): FileView {
  try {
    const v = window.localStorage.getItem(FILE_VIEW_KEY);
    return v === "deps" || v === "graph" || v === "calls" ? v : "tree";
  } catch {
    return "tree";
  }
}

export function writeFileView(view: FileView): void {
  try {
    window.localStorage.setItem(FILE_VIEW_KEY, view);
  } catch {
    /* localStorage unavailable; the choice lasts for this page only */
  }
}

/** How the Calls view shows the call graph: boxes and arrows, or an indented call tree. */
export type CallsMode = "graph" | "tree";

const CALLS_MODE_KEY = "prv:callsMode";

export function readCallsMode(): CallsMode {
  try {
    return window.localStorage.getItem(CALLS_MODE_KEY) === "tree" ? "tree" : "graph";
  } catch {
    return "graph";
  }
}

export function writeCallsMode(mode: CallsMode): void {
  try {
    window.localStorage.setItem(CALLS_MODE_KEY, mode);
  } catch {
    /* localStorage unavailable; the choice lasts for this page only */
  }
}

export type Fetched<T> =
  | { kind: "loading" }
  | { kind: "ready"; data: T }
  | { kind: "error"; message: string };

export type DepsState =
  | { kind: "loading" }
  | { kind: "ready"; edges: DepEdges }
  | { kind: "error"; message: string };

/**
 * Import edges among the changed files, fetched only while the Deps view is
 * shown, and again whenever the diff reloads (a new `files` array).
 */
export function useDeps(url: string, files: FileDiff[], enabled: boolean): DepsState {
  const state = useFetched<DepEdges>(url, files, enabled);
  return state.kind === "ready" ? { kind: "ready", edges: state.data } : state;
}

/**
 * JSON from `url`, fetched only while `enabled`, and again whenever the diff
 * reloads (a new `files` array).
 */
export function useFetched<T>(url: string, files: FileDiff[], enabled: boolean): Fetched<T> {
  const [state, setState] = useState<Fetched<T>>({ kind: "loading" });
  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(url);
        const body = (await res.json().catch(() => null)) as unknown;
        if (cancelled) return;
        if (!res.ok) {
          const error = (body as { error?: string } | null)?.error;
          setState({ kind: "error", message: error ?? `HTTP ${res.status}` });
        } else {
          setState({ kind: "ready", data: body as T });
        }
      } catch (e) {
        if (!cancelled)
          setState({ kind: "error", message: e instanceof Error ? e.message : String(e) });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [url, files, enabled]);
  return state;
}
