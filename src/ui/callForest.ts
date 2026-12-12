/** Arranges the changed functions as a call tree for the Calls view's Tree mode. */

import type { CallGraph } from "../shared/calls";
import { buildDepForest, isTestFile, type DepForest } from "./depForest";

/**
 * The Deps view's forest, over functions: roots are the functions no other
 * changed function calls, each with the functions it calls nested under it,
 * so the depth of a row is its depth in the call chain. A function called
 * from several places is expanded the first time and marked `repeat` after;
 * a call back up the chain is marked `cycle`. Node `path`s are function ids.
 * Order: functions in test files last, then by file, then by line.
 */
export function buildCallForest(graph: CallGraph): DepForest {
  const byId = new Map(graph.nodes.map((n) => [n.id, n]));
  const edges: Record<string, string[]> = {};
  for (const e of graph.edges) (edges[e.from] ??= []).push(e.to);
  const order = (a: string, b: string) => {
    const x = byId.get(a)!;
    const y = byId.get(b)!;
    return (
      Number(isTestFile(x.path)) - Number(isTestFile(y.path)) ||
      x.path.localeCompare(y.path) ||
      x.line - y.line
    );
  };
  return buildDepForest(
    graph.nodes.map((n) => n.id),
    edges,
    order,
  );
}
