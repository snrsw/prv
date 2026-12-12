import { useEffect, useState } from "react";
import type { DepEdges } from "../deps/graph";
import type { FileDiff } from "./types";

export type FileView = "tree" | "deps" | "graph";

const FILE_VIEW_KEY = "prv:fileView";

export function readFileView(): FileView {
  try {
    const v = window.localStorage.getItem(FILE_VIEW_KEY);
    return v === "deps" || v === "graph" ? v : "tree";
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

export type DepsState =
  | { kind: "loading" }
  | { kind: "ready"; edges: DepEdges }
  | { kind: "error"; message: string };

/**
 * Import edges among the changed files, fetched only while the Deps view is
 * shown, and again whenever the diff reloads (a new `files` array).
 */
export function useDeps(url: string, files: FileDiff[], enabled: boolean): DepsState {
  const [state, setState] = useState<DepsState>({ kind: "loading" });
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
          setState({ kind: "ready", edges: body as DepEdges });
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
