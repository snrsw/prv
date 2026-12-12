import { memo, useEffect, useMemo, useState } from "react";
import hljs from "highlight.js";
import { encodeMode } from "../../shared/modeQuery";
import type { SymbolHit } from "../../shared/symbols";
import { splitHighlightedLines } from "../highlightLines";
import { languageHint } from "../languages";
import { splitPath } from "../paths";
import { groupByFile, rankDefinitions, type SymbolOrigin } from "../symbolNav";
import type { FileContent, FileSide, ServerMode } from "../types";
import type { SymbolState } from "../useSymbol";

/** Lines shown above and below a peeked line. */
const PEEK_BEFORE = 4;
const PEEK_AFTER = 12;

export type SymbolView = {
  name: string;
  side: FileSide;
  origin: SymbolOrigin;
  /** The hit whose code is unfolded in the pane (a jump target not on the page). */
  peek: SymbolHit | null;
};

const hitKey = (h: SymbolHit) => `${h.path}:${h.line}`;

/**
 * The Symbol tab: where the clicked name is defined, and every other line
 * that mentions it, grouped by file. A row jumps to its line when the file
 * is a card on the page, and otherwise unfolds a few lines of it here.
 */
export const SymbolPane = memo(function SymbolPane({
  view,
  state,
  mode,
  changed,
  onOpen,
  onPeek,
}: {
  view: SymbolView;
  state: SymbolState;
  mode: ServerMode | null;
  changed: ReadonlySet<string>;
  /** Jump to a hit; false when its file is not on the page. */
  onOpen: (hit: SymbolHit) => boolean;
  onPeek: (hit: SymbolHit | null) => void;
}) {
  const result = state.kind === "ready" ? state.result : null;
  const definitions = useMemo(
    () => (result ? rankDefinitions(result.definitions, view.origin, changed) : []),
    [result, view.origin, changed],
  );
  const refGroups = useMemo(
    () => (result ? groupByFile(result.references, view.origin, changed) : []),
    [result, view.origin, changed],
  );
  const word = useMemo(() => new RegExp(`(?<![\\w$])${view.name}(?![\\w$])`, "g"), [view.name]);
  const peekKey = view.peek ? hitKey(view.peek) : null;

  const open = (hit: SymbolHit) => {
    if (onOpen(hit)) onPeek(null);
    else onPeek(peekKey === hitKey(hit) ? null : hit);
  };

  const row = (hit: SymbolHit, showPath: boolean) => {
    const key = hitKey(hit);
    const isOrigin = hit.path === view.origin.path && hit.line === view.origin.line;
    return (
      <li key={key}>
        <button
          type="button"
          className={"symbol-hit" + (isOrigin ? " is-origin" : "")}
          onClick={() => open(hit)}
          title={`${hit.path}:${hit.line}${changed.has(hit.path) ? "" : " (not in this diff)"}`}
        >
          {showPath && <span className="symbol-hit-path">{splitPath(hit.path).name}</span>}
          <span className="symbol-hit-line">{hit.line}</span>
          <code className="symbol-hit-text">{markName(hit.text.trim(), word)}</code>
        </button>
        {peekKey === key && <SymbolPeek mode={mode} side={view.side} hit={hit} name={view.name} />}
      </li>
    );
  };

  return (
    <div className="symbol-pane">
      <div className="symbol-head">
        <code className="symbol-name">{view.name}</code>
        {view.side === "old" && <span className="symbol-side">base</span>}
      </div>
      {state.kind === "loading" && <div className="symbol-note">Searching…</div>}
      {state.kind === "error" && <div className="symbol-note is-error">Error: {state.message}</div>}
      {result && (
        <>
          <section className="symbol-section">
            <h3>
              Definition{definitions.length === 1 ? "" : "s"} <span>{definitions.length}</span>
            </h3>
            {definitions.length === 0 ? (
              <div className="symbol-note">No definition found.</div>
            ) : (
              <ul className="symbol-hits">{definitions.map((h) => row(h, true))}</ul>
            )}
          </section>
          <section className="symbol-section">
            <h3>
              References <span>{result.references.length}</span>
            </h3>
            {refGroups.map((g) => (
              <div key={g.path} className="symbol-file">
                <div className="symbol-file-path" title={g.path}>
                  <span className="symbol-file-dir">{splitPath(g.path).dir}</span>
                  {splitPath(g.path).name}
                  {changed.has(g.path) && <span className="symbol-file-changed">changed</span>}
                </div>
                <ul className="symbol-hits">{g.hits.map((h) => row(h, false))}</ul>
              </div>
            ))}
            {result.truncated && <div className="symbol-note">Showing the first matches only.</div>}
          </section>
        </>
      )}
    </div>
  );
});

function markName(text: string, word: RegExp): React.ReactNode[] {
  const out: React.ReactNode[] = [];
  let last = 0;
  for (const m of text.matchAll(word)) {
    out.push(text.slice(last, m.index), <mark key={m.index}>{m[0]}</mark>);
    last = m.index + m[0].length;
  }
  out.push(text.slice(last));
  return out;
}

// File text by side and path, kept for the page's life; peeks are small reads.
const fileCache = new Map<string, Promise<FileContent>>();

function fetchFile(mode: ServerMode | null, path: string, side: FileSide): Promise<FileContent> {
  const url = new URL("/api/file", window.location.origin);
  if (mode) encodeMode(mode, url.searchParams);
  url.searchParams.set("file", path);
  url.searchParams.set("side", side);
  const key = url.search;
  let p = fileCache.get(key);
  if (!p) {
    p = fetch(url.pathname + url.search).then(async (r) => {
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return (await r.json()) as FileContent;
    });
    fileCache.set(key, p);
    p.catch(() => fileCache.delete(key));
  }
  return p;
}

/** A few highlighted lines around a hit, for a file that is not on the page. */
function SymbolPeek({
  mode,
  side,
  hit,
  name,
}: {
  mode: ServerMode | null;
  side: FileSide;
  hit: SymbolHit;
  name: string;
}) {
  const [content, setContent] = useState<FileContent | { kind: "error"; message: string } | null>(
    null,
  );
  useEffect(() => {
    let cancelled = false;
    fetchFile(mode, hit.path, side).then(
      (c) => !cancelled && setContent(c),
      (e: unknown) =>
        !cancelled &&
        setContent({ kind: "error", message: e instanceof Error ? e.message : String(e) }),
    );
    return () => {
      cancelled = true;
    };
  }, [mode, hit.path, side]);

  const lines = useMemo(() => {
    if (content?.kind !== "text") return null;
    const all = content.content.split("\n");
    const from = Math.max(1, hit.line - PEEK_BEFORE);
    const to = Math.min(all.length, hit.line + PEEK_AFTER);
    const text = all.slice(from - 1, to).join("\n");
    const lang = languageHint(hit.path);
    const html = hljs.getLanguage(lang)
      ? splitHighlightedLines(hljs.highlight(text, { language: lang, ignoreIllegals: true }).value)
      : null;
    return { from, html, plain: text.split("\n") };
  }, [content, hit.path, hit.line]);

  if (content === null) return <div className="symbol-note">loading…</div>;
  if (content.kind === "error")
    return <div className="symbol-note is-error">Error: {content.message}</div>;
  if (!lines) return <div className="symbol-note">File not available.</div>;
  return (
    <div className="symbol-peek" aria-label={`${hit.path} around line ${hit.line} (${name})`}>
      <div className="symbol-peek-path">{hit.path}</div>
      <pre className="symbol-peek-code">
        {lines.plain.map((plain, i) => {
          const n = lines.from + i;
          const html = lines.html?.[i];
          return (
            <div key={n} className={"symbol-peek-line" + (n === hit.line ? " is-target" : "")}>
              <span className="symbol-peek-num">{n}</span>
              {html === undefined ? (
                <span>{plain}</span>
              ) : (
                <span dangerouslySetInnerHTML={{ __html: html }} />
              )}
            </div>
          );
        })}
      </pre>
    </div>
  );
}
