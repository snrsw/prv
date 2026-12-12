import { useEffect, useMemo, useRef, useState } from "react";
import type { CallGraph as CallGraphData, FnNode } from "../../shared/calls";
import { CLUSTER_HEAD, layoutCallGraph, type FnBox } from "../callGraphLayout";
import { basename } from "../paths";

const LABEL_CHARS = 16;
const FILE_CHARS = 18;

/**
 * The Calls view: the changed functions grouped into one box per file,
 * callers above the functions they call, one arrow per reference. A call
 * inside one file curves along the box's side. Hovering a function lights
 * its arrows and neighbours; clicking it jumps to the function, and clicking
 * a file's name opens the file. Files with no call are listed under the graph.
 */
export function CallGraph({
  graph,
  activePath,
  onSelect,
  onSelectFile,
}: {
  graph: CallGraphData;
  activePath: string | null;
  onSelect: (path: string, line: number) => void;
  onSelectFile: (path: string) => void;
}) {
  // Wrap wide rows to the sidebar's width, which the reader can resize.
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
  const layout = useMemo(() => layoutCallGraph(graph, maxWidth), [graph, maxWidth]);
  const fnById = useMemo(() => new Map(graph.nodes.map((n) => [n.id, n])), [graph]);
  const boxById = useMemo(() => new Map(layout.nodes.map((n) => [n.id, n])), [layout]);
  const [hover, setHover] = useState<string | null>(null);
  const activeRef = useRef<SVGGElement>(null);

  // Follow scroll-spy, as the other views do.
  useEffect(() => {
    activeRef.current?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [activePath]);

  const neighbours = useMemo(() => {
    const set = new Set<string>();
    if (hover === null) return set;
    for (const e of layout.edges) {
      if (e.from === hover) set.add(e.to);
      if (e.to === hover) set.add(e.from);
    }
    return set;
  }, [hover, layout]);

  if (graph.nodes.length === 0) {
    return <div className="sidebar-empty">No changed functions.</div>;
  }
  return (
    <div className="dep-graph" ref={rootRef}>
      {layout.clusters.length > 0 && (
        <div className="dep-graph-canvas">
          <svg
            width={layout.width}
            height={layout.height}
            role="group"
            aria-label="Call graph of the changed functions, grouped by file"
          >
            <defs>
              {(["", "lit"] as const).map((k) => (
                <marker
                  key={k}
                  id={`call-arrow${k && "-" + k}`}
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
            {layout.clusters.map((c) => (
              <g
                key={c.path}
                ref={c.path === activePath ? activeRef : undefined}
                className={"call-cluster" + (c.path === activePath ? " active" : "")}
                transform={`translate(${c.x},${c.y})`}
              >
                <title>{c.path}</title>
                <rect width={c.w} height={c.h} rx={8} />
                <text
                  className="call-cluster-name"
                  x={8}
                  y={CLUSTER_HEAD / 2 + 3}
                  dominantBaseline="central"
                  role="button"
                  tabIndex={0}
                  aria-label={`Open ${c.path}`}
                  onClick={() => onSelectFile(c.path)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      onSelectFile(c.path);
                    }
                  }}
                >
                  {truncate(basename(c.path), FILE_CHARS)}
                </text>
              </g>
            ))}
            {layout.edges.map((e) => {
              const a = boxById.get(e.from);
              const b = boxById.get(e.to);
              if (!a || !b) return null;
              const lit = hover !== null && (e.from === hover || e.to === hover);
              return (
                <path
                  key={`${e.from}\0${e.to}`}
                  className={`dep-edge${lit ? " lit" : hover !== null ? " dimmed" : ""}`}
                  d={callEdgePath(a, b)}
                  markerEnd={lit ? "url(#call-arrow-lit)" : "url(#call-arrow)"}
                />
              );
            })}
            {layout.nodes.map((n) => {
              const fn = fnById.get(n.id)!;
              return (
                <g
                  key={n.id}
                  className={
                    "dep-node" +
                    (hover === n.id ? " hover" : "") +
                    (neighbours.has(n.id) ? " linked" : "") +
                    (hover !== null && n.id !== hover && !neighbours.has(n.id) ? " dimmed" : "")
                  }
                  transform={`translate(${n.x},${n.y})`}
                  role="button"
                  tabIndex={0}
                  aria-label={`${fn.name} — ${fn.path}:${fn.line}`}
                  onClick={() => onSelect(fn.path, fn.line)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      onSelect(fn.path, fn.line);
                    }
                  }}
                  onMouseEnter={() => setHover(n.id)}
                  onMouseLeave={() => setHover(null)}
                  onFocus={() => setHover(n.id)}
                  onBlur={() => setHover(null)}
                >
                  <title>{`${fn.name} — ${fn.path}:${fn.line}`}</title>
                  <rect width={n.w} height={n.h} rx={6} />
                  <text x={8} y={n.h / 2} dominantBaseline="central">
                    {truncate(fn.name, LABEL_CHARS)}
                  </text>
                </g>
              );
            })}
          </svg>
        </div>
      )}
      {layout.unlinked.length > 0 && (
        <div className="call-unlinked">
          <div className="call-unlinked-head">
            {layout.clusters.length === 0 ? "No calls between them" : "Unlinked"}
          </div>
          <ul>
            {layout.unlinked.map((id) => {
              const n = fnById.get(id)!;
              return (
                <li key={id}>
                  <UnlinkedFn n={n} active={n.path === activePath} onSelect={onSelect} />
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </div>
  );
}

/**
 * An arrow between two function boxes. One stacked above or below the other
 * (in the same file box, or one column) curves out along their right edges;
 * otherwise the arrow leaves the side facing the target.
 */
function callEdgePath(a: FnBox, b: FnBox): string {
  const ay = a.y + a.h / 2;
  const by = b.y + b.h / 2;
  if (Math.abs(a.x - b.x) < a.w / 2) {
    const x1 = a.x + a.w;
    const x2 = b.x + b.w;
    // Stay inside the file box's padding and half the gap beside it.
    const bulge = Math.min(12, 5 + Math.abs(by - ay) / 12);
    return `M${x1},${ay} C${x1 + bulge},${ay} ${x2 + bulge},${by} ${x2},${by}`;
  }
  const right = b.x > a.x;
  const x1 = right ? a.x + a.w : a.x;
  const x2 = right ? b.x : b.x + b.w;
  const mid = (x1 + x2) / 2;
  return `M${x1},${ay} C${mid},${ay} ${mid},${by} ${x2},${by}`;
}

function UnlinkedFn({
  n,
  active,
  onSelect,
}: {
  n: FnNode;
  active: boolean;
  onSelect: (path: string, line: number) => void;
}) {
  return (
    <button
      type="button"
      className={"call-unlinked-row" + (active ? " active" : "")}
      title={`${n.path}:${n.line}`}
      onClick={() => onSelect(n.path, n.line)}
    >
      <span className="call-unlinked-name">{n.name}</span>
      <span className="call-unlinked-file">{basename(n.path)}</span>
    </button>
  );
}

function truncate(s: string, n: number): string {
  return s.length <= n ? s : s.slice(0, n - 1) + "…";
}
