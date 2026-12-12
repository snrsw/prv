import { useEffect, useMemo, useRef, useState } from "react";
import type { CallGraph as CallGraphData, FnNode } from "../../shared/calls";
import { CLUSTER_HEAD, layoutCallGraph, type ClusterBox, type FnBox } from "../callGraphLayout";
import { basename } from "../paths";
import { chainOf } from "../chain";

const LABEL_CHARS = 16;
const FILE_CHARS = 18;
const NONE: ReadonlySet<string> = new Set();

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

  const clusterByPath = useMemo(() => new Map(layout.clusters.map((c) => [c.path, c])), [layout]);
  // A hovered file lights its chain of file arrows: the files leading to it and those it leads to.
  const [hoverFile, setHoverFile] = useState<string | null>(null);
  const fileChain = useMemo(
    () => (hoverFile === null ? null : chainOf(layout.fileEdges, hoverFile)),
    [hoverFile, layout],
  );
  const fileNeighbours = fileChain?.nodes ?? NONE;

  // A hovered function shows the calls along its whole chain (its callers'
  // callers, its callees' callees), and lights the functions on it.
  const fnChain = useMemo(
    () => (hover === null ? null : chainOf(layout.edges, hover)),
    [hover, layout],
  );
  const hoverEdges = useMemo(
    () =>
      [...(fnChain?.edges ?? [])]
        .filter((e) => boxById.has(e.from) && boxById.has(e.to))
        .sort((a, b) => Number(isDirect(a, hover)) - Number(isDirect(b, hover))),
    [fnChain, boxById, hover],
  );
  const neighbours = fnChain?.nodes ?? NONE;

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
              {(["", "lit", "far"] as const).map((k) => (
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
            {/* At rest, one arrow per pair of files, under the boxes so none crosses a function. */}
            {layout.fileEdges.map((e) => {
              const a = clusterByPath.get(e.from)!;
              const b = clusterByPath.get(e.to)!;
              const lit = fileChain !== null && fileChain.edges.has(e);
              const far = lit && e.from !== hoverFile && e.to !== hoverFile;
              const dim = hover !== null || (hoverFile !== null && !lit);
              return (
                <path
                  key={`${e.from}\0${e.to}`}
                  className={`dep-edge call-file-edge${lit ? (far ? " lit far" : " lit") : dim ? " dimmed" : ""}`}
                  d={e.points ? roundedPath(e.points) : cycleEdgePath(a, b)}
                  markerEnd={
                    far ? "url(#call-arrow-far)" : lit ? "url(#call-arrow-lit)" : "url(#call-arrow)"
                  }
                />
              );
            })}
            {layout.clusters.map((c) => (
              <g
                key={c.path}
                ref={c.path === activePath ? activeRef : undefined}
                className={
                  "call-cluster" +
                  (c.path === activePath ? " active" : "") +
                  (hoverFile !== null && hoverFile !== c.path && !fileNeighbours.has(c.path)
                    ? " dimmed"
                    : "")
                }
                transform={`translate(${c.x},${c.y})`}
                onMouseEnter={() => setHoverFile(c.path)}
                onMouseLeave={() => setHoverFile(null)}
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
            {layout.nodes.map((n) => {
              const fn = fnById.get(n.id)!;
              return (
                <g
                  key={n.id}
                  className={
                    "dep-node" +
                    (hover === n.id ? " hover" : "") +
                    (fnChain?.direct.has(n.id)
                      ? " linked"
                      : neighbours.has(n.id)
                        ? " linked-far"
                        : "") +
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
            {/* The calls on the hovered function's chain, over everything; none at rest.
                Its own calls are drawn last, so they sit over the indirect ones. */}
            {hoverEdges.map((e) => {
              const far = e.from !== hover && e.to !== hover;
              return (
                <path
                  key={`${e.from}\0${e.to}`}
                  className={`dep-edge lit call-fn-edge${far ? " far" : ""}`}
                  d={callEdgePath(boxById.get(e.from)!, boxById.get(e.to)!)}
                  markerEnd={far ? "url(#call-arrow-far)" : "url(#call-arrow-lit)"}
                />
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

/** A routed file arrow: straight runs through the gaps, with rounded corners. */
function roundedPath(points: [number, number][]): string {
  const R = 6;
  let d = `M${points[0]![0]},${points[0]![1]}`;
  for (let i = 1; i < points.length - 1; i++) {
    const [px, py] = points[i - 1]!;
    const [x, y] = points[i]!;
    const [nx, ny] = points[i + 1]!;
    const r = Math.min(R, Math.hypot(x - px, y - py) / 2, Math.hypot(nx - x, ny - y) / 2);
    const ux = Math.sign(x - px) * r;
    const uy = Math.sign(y - py) * r;
    const vx = Math.sign(nx - x) * r;
    const vy = Math.sign(ny - y) * r;
    d += ` L${x - ux},${y - uy} Q${x},${y} ${x + vx},${y + vy}`;
  }
  const [lx, ly] = points[points.length - 1]!;
  return `${d} L${lx},${ly}`;
}

/**
 * An arrow to a file in the same row or one above (a cycle): it runs over
 * the boxes, between their headers, from the side facing the target.
 */
function cycleEdgePath(a: ClusterBox, b: ClusterBox): string {
  const y1 = a.y + CLUSTER_HEAD / 2;
  const y2 = b.y + CLUSTER_HEAD / 2;
  const right = b.x > a.x;
  const x1 = right ? a.x + a.w : a.x;
  const x2 = right ? b.x : b.x + b.w;
  const bend = Math.max(20, Math.abs(x2 - x1) / 2);
  const dir = right ? 1 : -1;
  return `M${x1},${y1} C${x1 + dir * bend},${y1 - 24} ${x2 - dir * bend},${y2 - 24} ${x2},${y2}`;
}

/** A call to or from the hovered function itself, not further along its chain. */
function isDirect(e: { from: string; to: string }, hover: string | null): boolean {
  return e.from === hover || e.to === hover;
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
    // Shown only on hover, over everything, so a longer arc may bulge
    // further out: arcs of different lengths nest instead of stacking.
    // An arrow leaves above a box's middle and arrives below it, so the
    // arrows out of and into one box don't meet at a point.
    const bulge = Math.min(72, 10 + Math.abs(by - ay) * 0.3);
    const y1 = ay - 4;
    const y2 = by + 4;
    return `M${x1},${y1} C${x1 + bulge},${y1} ${x2 + bulge},${y2} ${x2},${y2}`;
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
