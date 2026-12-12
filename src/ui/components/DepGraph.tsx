import { useEffect, useMemo, useRef, useState } from "react";
import type { DepEdges } from "../../deps/graph";
import { layoutDepGraph, NODE_H, NODE_W, type GraphNode } from "../depGraphLayout";
import { basename } from "../paths";
import type { FileDiff } from "../types";
import type { FileUiState } from "../useFileUiState";
import { StatusIcon } from "./StatusIcon";

const LABEL_CHARS = 14;

/**
 * The Graph view: changed files as boxes, importers above what they import,
 * one arrow per import. Hovering a box highlights its arrows; clicking opens
 * the file. Files with no import relation are listed under the graph.
 */
export function DepGraph({
  files,
  edges,
  activePath,
  onSelect,
  ui,
  openByFile,
  renderUnlinked,
}: {
  files: FileDiff[];
  edges: DepEdges;
  activePath: string | null;
  onSelect: (path: string) => void;
  ui: FileUiState;
  openByFile: Record<string, number>;
  renderUnlinked: (paths: string[]) => React.ReactNode;
}) {
  // Wrap wide layers to the sidebar's width, which the reader can resize.
  const rootRef = useRef<HTMLDivElement>(null);
  const [maxWidth, setMaxWidth] = useState(Infinity);
  useEffect(() => {
    const el = rootRef.current;
    if (!el) return;
    const measure = () => setMaxWidth(el.clientWidth > 0 ? el.clientWidth : Infinity);
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const layout = useMemo(
    () =>
      layoutDepGraph(
        files.map((f) => f.path),
        edges,
        maxWidth,
      ),
    [files, edges, maxWidth],
  );
  const status = useMemo(() => new Map(files.map((f) => [f.path, f.status])), [files]);
  const byPath = useMemo(() => new Map(layout.nodes.map((n) => [n.path, n])), [layout]);
  const [hover, setHover] = useState<string | null>(null);
  const activeRef = useRef<SVGGElement>(null);

  // Follow scroll-spy, as the list views do.
  useEffect(() => {
    activeRef.current?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [activePath]);

  // The hovered node, or else the selected one, lights its direct imports and
  // importers and fades the rest. A selected file outside the graph fades nothing.
  const focus = [hover, activePath].find((p) => p !== null && byPath.has(p)) ?? null;
  const neighbours = useMemo(() => {
    const set = new Set<string>();
    if (focus === null) return set;
    for (const e of layout.edges) {
      if (e.from === focus) set.add(e.to);
      if (e.to === focus) set.add(e.from);
    }
    return set;
  }, [focus, layout]);
  return (
    <div className="dep-graph" ref={rootRef}>
      {layout.nodes.length > 0 ? (
        <div className="dep-graph-canvas">
          <svg
            width={layout.width}
            height={layout.height}
            role="group"
            aria-label="Import graph of the changed files"
          >
            <defs>
              {(["", "lit"] as const).map((k) => (
                <marker
                  key={k}
                  id={`dep-arrow${k && "-" + k}`}
                  className={`dep-arrow${k && " " + k}`}
                  viewBox="0 0 8 8"
                  refX="7"
                  refY="4"
                  markerWidth="7"
                  markerHeight="7"
                  orient="auto"
                >
                  <path d="M0,0 L8,4 L0,8 z" />
                </marker>
              ))}
            </defs>
            {layout.edges.map((e) => {
              const a = byPath.get(e.from)!;
              const b = byPath.get(e.to)!;
              const lit = focus !== null && (e.from === focus || e.to === focus);
              return (
                <path
                  key={`${e.from}\0${e.to}`}
                  className={`dep-edge${lit ? " lit" : focus !== null ? " dimmed" : ""}${e.back ? " back" : ""}`}
                  d={edgePath(a, b, e.back)}
                  markerEnd={lit ? "url(#dep-arrow-lit)" : "url(#dep-arrow)"}
                />
              );
            })}
            {layout.nodes.map((n) => {
              const active = n.path === activePath;
              const open = openByFile[n.path] ?? 0;
              return (
                <g
                  key={n.path}
                  ref={active ? activeRef : undefined}
                  className={
                    "dep-node" +
                    (active ? " active" : "") +
                    (ui[n.path]?.viewed ? " viewed" : "") +
                    (hover === n.path ? " hover" : "") +
                    (neighbours.has(n.path) ? " linked" : "") +
                    (focus !== null && n.path !== focus && !neighbours.has(n.path) ? " dimmed" : "")
                  }
                  transform={`translate(${n.x},${n.y})`}
                  role="button"
                  tabIndex={0}
                  aria-label={n.path}
                  onClick={() => onSelect(n.path)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      onSelect(n.path);
                    }
                  }}
                  onMouseEnter={() => setHover(n.path)}
                  onMouseLeave={() => setHover(null)}
                  onFocus={() => setHover(n.path)}
                  onBlur={() => setHover(null)}
                >
                  <title>{n.path}</title>
                  <rect width={NODE_W} height={NODE_H} rx={6} />
                  <svg x={5} y={(NODE_H - 14) / 2} width={14} height={14} overflow="visible">
                    <StatusIcon status={status.get(n.path) ?? "modified"} size={14} />
                  </svg>
                  <text x={22} y={NODE_H / 2} dominantBaseline="central">
                    {truncate(basename(n.path), open > 0 ? LABEL_CHARS - 2 : LABEL_CHARS)}
                  </text>
                  {open > 0 && (
                    <g transform={`translate(${NODE_W - 14},${NODE_H / 2})`}>
                      <circle r={7} className="dep-node-badge" />
                      <text
                        className="dep-node-badge-text"
                        textAnchor="middle"
                        dominantBaseline="central"
                      >
                        {open > 9 ? "9+" : open}
                      </text>
                    </g>
                  )}
                </g>
              );
            })}
          </svg>
        </div>
      ) : null}
      {layout.unlinked.length > 0 && renderUnlinked(layout.unlinked)}
    </div>
  );
}

function edgePath(a: GraphNode, b: GraphNode, back: boolean): string {
  const ax = a.x + NODE_W / 2;
  const bx = b.x + NODE_W / 2;
  if (back) {
    // Upward: leave the top of the importer, arrive at the bottom of the imported file.
    const y1 = a.y;
    const y2 = b.y + NODE_H;
    const bend = Math.max(24, (y1 - y2) / 2);
    return `M${ax},${y1} C${ax + 30},${y1 - bend} ${bx + 30},${y2 + bend} ${bx},${y2}`;
  }
  const y1 = a.y + NODE_H;
  const y2 = b.y;
  const mid = (y1 + y2) / 2;
  return `M${ax},${y1} C${ax},${mid} ${bx},${mid} ${bx},${y2}`;
}

function truncate(s: string, n: number): string {
  return s.length <= n ? s : s.slice(0, n - 1) + "…";
}
