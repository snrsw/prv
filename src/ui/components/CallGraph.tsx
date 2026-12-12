import { useCallback, useMemo } from "react";
import type { DepEdges } from "../../deps/graph";
import type { CallGraph as CallGraphData, FnNode } from "../../shared/calls";
import { basename } from "../paths";
import { GraphCanvas } from "./GraphCanvas";

/**
 * The Calls view: the changed functions as boxes, callers above the
 * functions they call, one arrow per reference. Clicking a box jumps to the
 * function. Changed functions that call, and are called by, no other changed
 * function are listed under the graph.
 */
export function CallGraph({
  graph,
  activePath,
  onSelect,
}: {
  graph: CallGraphData;
  activePath: string | null;
  onSelect: (path: string, line: number) => void;
}) {
  const byId = useMemo(() => new Map(graph.nodes.map((n) => [n.id, n])), [graph]);
  const ids = useMemo(() => graph.nodes.map((n) => n.id), [graph]);
  const edges = useMemo(() => {
    const out: DepEdges = {};
    for (const e of graph.edges) (out[e.from] ??= []).push(e.to);
    return out;
  }, [graph]);
  const look = useCallback(
    (id: string) => {
      const n = byId.get(id)!;
      return {
        label: n.name,
        title: `${n.name} — ${n.path}:${n.line}`,
        active: n.path === activePath,
      };
    },
    [byId, activePath],
  );
  const select = useCallback(
    (id: string) => {
      const n = byId.get(id);
      if (n) onSelect(n.path, n.line);
    },
    [byId, onSelect],
  );
  if (graph.nodes.length === 0) {
    return <div className="sidebar-empty">No changed functions.</div>;
  }
  return (
    <GraphCanvas
      ids={ids}
      edges={edges}
      look={look}
      onSelect={select}
      ariaLabel="Call graph of the changed functions"
      renderUnlinked={(unlinked) => (
        <div className="call-unlinked">
          <div className="call-unlinked-head">
            {unlinked.length === ids.length ? "No calls between them" : "Unlinked"}
          </div>
          <ul>
            {unlinked.map((id) => {
              const n = byId.get(id)!;
              return (
                <li key={id}>
                  <UnlinkedFn n={n} active={n.path === activePath} onSelect={onSelect} />
                </li>
              );
            })}
          </ul>
        </div>
      )}
    />
  );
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
