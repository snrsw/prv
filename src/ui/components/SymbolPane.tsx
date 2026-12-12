import { memo, useEffect, useMemo, useState } from "react";
import hljs from "highlight.js";
import { encodeMode } from "../../shared/modeQuery";
import type { SymbolHit } from "../../shared/symbols";
import { splitHighlightedLines } from "../highlightLines";
import { languageHint } from "../languages";
import { splitPath } from "../paths";
import {
  definitionSnippetEnd,
  groupByFile,
  rankDefinitions,
  type SymbolOrigin,
} from "../symbolNav";
import type { FileContent, FileSide, ServerMode } from "../types";
import type { SymbolState } from "../useSymbol";

/** Definitions shown with their body; any past these are one line each. */
const SNIPPET_DEFS = 10;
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

  const row = (hit: SymbolHit, showPath: boolean, snippet = false) => {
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
          {!snippet && <code className="symbol-hit-text">{markName(hit.text.trim(), word)}</code>}
        </button>
        {snippet && peekKey !== key && (
          <DefinitionSnippet mode={mode} side={view.side} hit={hit} onOpen={() => open(hit)} />
        )}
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
              <ul className="symbol-hits">
                {definitions.map((h, i) => row(h, true, i < SNIPPET_DEFS))}
              </ul>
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

type FileText = { kind: "text"; lines: string[] } | { kind: "none"; message: string } | null;

/** The lines of `path` on `side`, or null while they load. */
function useFileLines(mode: ServerMode | null, path: string, side: FileSide): FileText {
  const [state, setState] = useState<{ key: string; text: FileText } | null>(null);
  const key = `${side}:${path}`;
  useEffect(() => {
    let cancelled = false;
    fetchFile(mode, path, side).then(
      (c) =>
        !cancelled &&
        setState({
          key,
          text:
            c.kind === "text"
              ? { kind: "text", lines: c.content.split("\n") }
              : { kind: "none", message: "File not available." },
        }),
      (e: unknown) =>
        !cancelled &&
        setState({
          key,
          text: { kind: "none", message: `Error: ${e instanceof Error ? e.message : String(e)}` },
        }),
    );
    return () => {
      cancelled = true;
    };
  }, [mode, path, side, key]);
  return state?.key === key ? state.text : null;
}

/**
 * Lines `from`..`to` (1-based, inclusive) of a file, highlighted, with line
 * numbers. Each line stays on one row: a line too long for the pane ends in
 * an ellipsis and shows in full on hover.
 */
function CodeLines({
  path,
  lines,
  from,
  to,
  target,
  numberFrom = from,
}: {
  path: string;
  lines: string[];
  from: number;
  to: number;
  /** The line to tint, if any is in range. */
  target: number;
  /** The number shown on the first line, when `lines` is not the whole file. */
  numberFrom?: number;
}) {
  const shown = useMemo(() => {
    const plain = lines.slice(from - 1, to);
    const lang = languageHint(path);
    const html = hljs.getLanguage(lang)
      ? splitHighlightedLines(
          hljs.highlight(plain.join("\n"), { language: lang, ignoreIllegals: true }).value,
        )
      : null;
    return { plain, html };
  }, [path, lines, from, to]);
  return (
    <pre className="symbol-code">
      {shown.plain.map((plain, i) => {
        const n = numberFrom + i;
        const html = shown.html?.[i];
        return (
          <div key={n} className={"symbol-code-line" + (n === target ? " is-target" : "")}>
            <span className="symbol-code-num">{n}</span>
            {html === undefined ? (
              <span className="symbol-code-text" title={plain}>
                {plain}
              </span>
            ) : (
              <span
                className="symbol-code-text"
                title={plain}
                dangerouslySetInnerHTML={{ __html: html }}
              />
            )}
          </div>
        );
      })}
    </pre>
  );
}

/** A definition shown whole: its declaration and body (see definitionSnippetEnd). */
function DefinitionSnippet({
  mode,
  side,
  hit,
  onOpen,
}: {
  mode: ServerMode | null;
  side: FileSide;
  hit: SymbolHit;
  onOpen: () => void;
}) {
  const file = useFileLines(mode, hit.path, side);
  // Until the file is in (or when it can't be read), the matched line stands in.
  const lines = file?.kind === "text" ? file.lines : null;
  return (
    // The row's button above is the keyboard way in; the code is a larger mouse target.
    <div className="symbol-def-code" onClick={onOpen}>
      {lines ? (
        <CodeLines
          path={hit.path}
          lines={lines}
          from={hit.line}
          to={definitionSnippetEnd(lines, hit.line)}
          target={-1}
        />
      ) : (
        <CodeLines
          path={hit.path}
          lines={[hit.text]}
          from={1}
          to={1}
          numberFrom={hit.line}
          target={-1}
        />
      )}
    </div>
  );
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
  const file = useFileLines(mode, hit.path, side);
  if (file === null) return <div className="symbol-note">loading…</div>;
  if (file.kind === "none") return <div className="symbol-note">{file.message}</div>;
  return (
    <div className="symbol-peek" aria-label={`${hit.path} around line ${hit.line} (${name})`}>
      <div className="symbol-peek-path">{hit.path}</div>
      <CodeLines
        path={hit.path}
        lines={file.lines}
        from={Math.max(1, hit.line - PEEK_BEFORE)}
        to={Math.min(file.lines.length, hit.line + PEEK_AFTER)}
        target={hit.line}
      />
    </div>
  );
}
