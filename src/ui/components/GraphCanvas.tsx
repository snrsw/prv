import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { DepEdges } from "../../deps/graph";
import { layoutDepGraph, NODE_H, NODE_W, type GraphNode } from "../depGraphLayout";
import { chainOf } from "../chain";

const LABEL_CHARS = 14;
const NONE: ReadonlySet<string> = new Set();

/** How one node of a GraphCanvas looks. */
export type NodeLook = {
  label: string;
  /** The tooltip: the full name. */
  title: string;
  /** A 14px glyph left of the label. */
  icon?: ReactNode;
  /** A count in a dot at the right end (open comments). */
  badge?: number;
  viewed?: boolean;
  /** Drawn as selected (the file the reader is in). */
  active?: boolean;
};

/**
 * A layered graph in the sidebar: boxes with arrows from each node to the
 * ones it depends on, sources above their targets. Hovering a box (or the
 * active one) lights its arrows and neighbours and fades the rest; clicking
 * selects it. Nodes with no edge are handed to `renderUnlinked`.
 */
export function GraphCanvas({
  ids,
  edges,
  look,
  onSelect,
  ariaLabel,
  renderUnlinked,
}: {
  ids: string[];
  edges: DepEdges;
  look: (id: string) => NodeLook;
  onSelect: (id: string) => void;
  ariaLabel: string;
  renderUnlinked: (ids: string[]) => ReactNode;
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
  const layout = useMemo(() => layoutDepGraph(ids, edges, maxWidth), [ids, edges, maxWidth]);
  const byId = useMemo(() => new Map(layout.nodes.map((n) => [n.path, n])), [layout]);
  const [hover, setHover] = useState<string | null>(null);
  const activeRef = useRef<SVGGElement>(null);
  const activeIds = layout.nodes.filter((n) => look(n.path).active).map((n) => n.path);

  // Follow scroll-spy, as the list views do.
  const activeKey = activeIds.join("\0");
  useEffect(() => {
    activeRef.current?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [activeKey]);

  // The hovered node, or else the single active one, lights its whole chain
  // (what leads to it and what it leads to) and fades the rest.
  const focus = hover ?? (activeIds.length === 1 ? activeIds[0]! : null);
  const chain = useMemo(
    () => (focus === null ? null : chainOf(layout.edges, focus)),
    [focus, layout],
  );
  const neighbours = chain?.nodes ?? NONE;
  return (
    <div className="dep-graph" ref={rootRef}>
      {layout.nodes.length > 0 ? (
        <div className="dep-graph-canvas">
          <svg width={layout.width} height={layout.height} role="group" aria-label={ariaLabel}>
            <defs>
              {(["", "lit", "far"] as const).map((k) => (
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
              const a = byId.get(e.from)!;
              const b = byId.get(e.to)!;
              const lit = chain !== null && chain.edges.has(e);
              const far = lit && e.from !== focus && e.to !== focus;
              return (
                <path
                  key={`${e.from}\0${e.to}`}
                  className={`dep-edge${lit ? (far ? " lit far" : " lit") : focus !== null ? " dimmed" : ""}${e.back ? " back" : ""}`}
                  d={edgePath(a, b, e.back)}
                  markerEnd={
                    far ? "url(#dep-arrow-far)" : lit ? "url(#dep-arrow-lit)" : "url(#dep-arrow)"
                  }
                />
              );
            })}
            {layout.nodes.map((n) => {
              const l = look(n.path);
              const badge = l.badge ?? 0;
              const textX = l.icon ? 22 : 8;
              const chars = LABEL_CHARS + (l.icon ? 0 : 2) - (badge > 0 ? 2 : 0);
              return (
                <g
                  key={n.path}
                  ref={l.active && activeIds[0] === n.path ? activeRef : undefined}
                  className={
                    "dep-node" +
                    (l.active ? " active" : "") +
                    (l.viewed ? " viewed" : "") +
                    (hover === n.path ? " hover" : "") +
                    (chain?.direct.has(n.path)
                      ? " linked"
                      : neighbours.has(n.path)
                        ? " linked-far"
                        : "") +
                    (focus !== null && n.path !== focus && !neighbours.has(n.path) ? " dimmed" : "")
                  }
                  transform={`translate(${n.x},${n.y})`}
                  role="button"
                  tabIndex={0}
                  aria-label={l.title}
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
                  <title>{l.title}</title>
                  <rect width={NODE_W} height={NODE_H} rx={6} />
                  {l.icon && (
                    <svg x={5} y={(NODE_H - 14) / 2} width={14} height={14} overflow="visible">
                      {l.icon}
                    </svg>
                  )}
                  <text x={textX} y={NODE_H / 2} dominantBaseline="central">
                    {truncate(l.label, chars)}
                  </text>
                  {badge > 0 && (
                    <g transform={`translate(${NODE_W - 14},${NODE_H / 2})`}>
                      <circle r={7} className="dep-node-badge" />
                      <text
                        className="dep-node-badge-text"
                        textAnchor="middle"
                        dominantBaseline="central"
                      >
                        {badge > 9 ? "9+" : badge}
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
    // Upward: leave the top of the source, arrive at the bottom of the target.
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
