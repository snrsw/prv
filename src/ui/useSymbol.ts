import { useEffect, useState } from "react";
import { encodeMode } from "../shared/modeQuery";
import type { SymbolResult } from "../shared/symbols";
import type { FileSide, ServerMode } from "./types";

export type SymbolState =
  | { kind: "loading" }
  | { kind: "ready"; result: SymbolResult }
  | { kind: "error"; message: string };

// Answers by URL, dropped whenever the diff reloads (a new `generation`).
const cache = new Map<string, Promise<SymbolResult>>();
let cacheGeneration: unknown = null;

function symbolUrl(mode: ServerMode | null, name: string, side: FileSide): string {
  const url = new URL("/api/symbol", window.location.origin);
  if (mode) encodeMode(mode, url.searchParams);
  url.searchParams.set("name", name);
  url.searchParams.set("side", side);
  return url.pathname + url.search;
}

function fetchSymbol(url: string, generation: unknown): Promise<SymbolResult> {
  if (generation !== cacheGeneration) {
    cache.clear();
    cacheGeneration = generation;
  }
  let p = cache.get(url);
  if (!p) {
    p = (async () => {
      const res = await fetch(url);
      const body = (await res.json().catch(() => null)) as unknown;
      if (!res.ok)
        throw new Error((body as { error?: string } | null)?.error ?? `HTTP ${res.status}`);
      return body as SymbolResult;
    })();
    cache.set(url, p);
    p.catch(() => cache.delete(url));
  }
  return p;
}

/** Start a lookup ahead of showing it, so the answer is in when it is asked for. */
export function prefetchSymbol(
  mode: ServerMode | null,
  name: string,
  side: FileSide,
  generation: unknown,
): void {
  fetchSymbol(symbolUrl(mode, name, side), generation).catch(() => {});
}

/**
 * Definitions and references of `name` on `side`, or null with no name.
 * `generation` changes when the diff reloads, so a lookup after a Refresh
 * reads the files as they are now.
 */
export function useSymbol(
  mode: ServerMode | null,
  name: string | null,
  side: FileSide,
  generation: unknown,
): SymbolState | null {
  const [state, setState] = useState<{ key: string; state: SymbolState } | null>(null);
  const url = name ? symbolUrl(mode, name, side) : null;
  useEffect(() => {
    if (!url) return;
    let cancelled = false;
    setState((s) => (s?.key === url ? s : { key: url, state: { kind: "loading" } }));
    fetchSymbol(url, generation).then(
      (result) => !cancelled && setState({ key: url, state: { kind: "ready", result } }),
      (e: unknown) =>
        !cancelled &&
        setState({
          key: url,
          state: { kind: "error", message: e instanceof Error ? e.message : String(e) },
        }),
    );
    return () => {
      cancelled = true;
    };
  }, [url, generation]);
  if (!url) return null;
  return state?.key === url ? state.state : { kind: "loading" };
}
