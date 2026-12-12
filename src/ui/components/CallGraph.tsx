import { useEffect, useMemo, useRef, useState } from "react";
import type { CallGraph as CallGraphData, FnNode } from "../../shared/calls";
import { CLUSTER_HEAD, layoutCallGraph, type ClusterBox, type FnBox } from "../callGraphLayout";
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

  const clusterByPath = useMemo(() => new Map(layout.clusters.map((c) => [c.path, c])), [layout]);
  const ports = useMemo(() => edgePorts(layout.fileEdges, clusterByPath), [layout, clusterByPath]);
  // A hovered file lights the arrows to and from it, and the files at their other end.
  const [hoverFile, setHoverFile] = useState<string | null>(null);
  const fileNeighbours = useMemo(() => {
    const set = new Set<string>();
    for (const e of layout.fileEdges) {
      if (e.from === hoverFile) set.add(e.to);
      if (e.to === hoverFile) set.add(e.from);
    }
    return set;
  }, [hoverFile, layout]);

  // A hovered function shows its own calls, and lights the functions at their other end.
  const hoverEdges = useMemo(
    () =>
      hover === null
        ? []
        : layout.edges.filter(
            (e) => (e.from === hover || e.to === hover) && boxById.has(e.from) && boxById.has(e.to),
          ),
    [hover, layout, boxById],
  );
  const neighbours = useMemo(() => {
    const set = new Set<string>();
    for (const e of hoverEdges) set.add(e.from === hover ? e.to : e.from);
    return set;
  }, [hover, hoverEdges]);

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
            {/* At rest, one arrow per pair of files, under the boxes so none crosses a function. */}
            {layout.fileEdges.map((e) => {
              const a = clusterByPath.get(e.from)!;
              const b = clusterByPath.get(e.to)!;
              const lit = hoverFile !== null && (e.from === hoverFile || e.to === hoverFile);
              const dim = hover !== null || (hoverFile !== null && !lit);
              return (
                <path
                  key={`${e.from}\0${e.to}`}
                  className={`dep-edge call-file-edge${lit ? " lit" : dim ? " dimmed" : ""}`}
                  d={fileEdgePath(a, b, ports)}
                  markerEnd={lit ? "url(#call-arrow-lit)" : "url(#call-arrow)"}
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
            {/* The hovered function's own calls, over everything; none of them at rest. */}
            {hoverEdges.map((e) => (
              <path
                key={`${e.from}\0${e.to}`}
                className="dep-edge lit call-fn-edge"
                d={callEdgePath(boxById.get(e.from)!, boxById.get(e.to)!)}
                markerEnd="url(#call-arrow-lit)"
              />
            ))}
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

type Ports = Map<string, { out: number; in: number }>;

/**
 * Where each file arrow leaves its source and meets its target: the arrows
 * at one box edge are spread across it, in the order of the boxes at their
 * other end, so they don't share a point and cross less.
 */
function edgePorts(edges: { from: string; to: string }[], boxes: Map<string, ClusterBox>): Ports {
  const ports: Ports = new Map();
  const spread = (
    key: (e: { from: string; to: string }) => string,
    other: (e: { from: string; to: string }) => string,
    side: "out" | "in",
  ) => {
    const groups = new Map<string, { from: string; to: string }[]>();
    for (const e of edges) (groups.get(key(e)) ?? groups.set(key(e), []).get(key(e))!).push(e);
    for (const list of groups.values()) {
      list.sort((a, b) => boxes.get(other(a))!.x - boxes.get(other(b))!.x);
      list.forEach((e, i) => {
        const k = `${e.from}\0${e.to}`;
        const p = ports.get(k) ?? { out: 0.5, in: 0.5 };
        p[side] = (i + 1) / (list.length + 1);
        ports.set(k, p);
      });
    }
  };
  spread(
    (e) => e.from,
    (e) => e.to,
    "out",
  );
  spread(
    (e) => e.to,
    (e) => e.from,
    "in",
  );
  return ports;
}

/**
 * A file-to-file arrow. Down to a lower row it runs from the bottom of the
 * caller's box to the top of the callee's; to a box in the same row or above
 * (a cycle) it runs between their headers, from the side facing the target.
 */
function fileEdgePath(a: ClusterBox, b: ClusterBox, ports: Ports): string {
  const p = ports.get(`${a.path}\0${b.path}`) ?? { out: 0.5, in: 0.5 };
  if (b.y >= a.y + a.h) {
    const x1 = a.x + a.w * p.out;
    const y1 = a.y + a.h;
    const x2 = b.x + b.w * p.in;
    const y2 = b.y;
    const mid = (y1 + y2) / 2;
    return `M${x1},${y1} C${x1},${mid} ${x2},${mid} ${x2},${y2}`;
  }
  const y1 = a.y + CLUSTER_HEAD / 2;
  const y2 = b.y + CLUSTER_HEAD / 2;
  const right = b.x > a.x;
  const x1 = right ? a.x + a.w : a.x;
  const x2 = right ? b.x : b.x + b.w;
  const bend = Math.max(20, Math.abs(x2 - x1) / 2);
  const dir = right ? 1 : -1;
  return `M${x1},${y1} C${x1 + dir * bend},${y1 - 24} ${x2 - dir * bend},${y2 - 24} ${x2},${y2}`;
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
