/** A changed function: `id` is `path:line`, the line its declaration starts on. */
export type FnNode = { id: string; path: string; name: string; line: number };

/** What `/api/calls` answers: the changed functions and which of them refer to which. */
export type CallGraph = { nodes: FnNode[]; edges: { from: string; to: string }[] };
