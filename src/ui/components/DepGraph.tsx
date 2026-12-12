import { useCallback, useMemo } from "react";
import type { DepEdges } from "../../deps/graph";
import { basename } from "../paths";
import type { FileDiff } from "../types";
import type { FileUiState } from "../useFileUiState";
import { GraphCanvas } from "./GraphCanvas";
import { StatusIcon } from "./StatusIcon";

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
  const paths = useMemo(() => files.map((f) => f.path), [files]);
  const status = useMemo(() => new Map(files.map((f) => [f.path, f.status])), [files]);
  const look = useCallback(
    (path: string) => ({
      label: basename(path),
      title: path,
      icon: <StatusIcon status={status.get(path) ?? "modified"} size={14} />,
      badge: openByFile[path] ?? 0,
      viewed: ui[path]?.viewed ?? false,
      active: path === activePath,
    }),
    [status, openByFile, ui, activePath],
  );
  return (
    <GraphCanvas
      ids={paths}
      edges={edges}
      look={look}
      onSelect={onSelect}
      ariaLabel="Import graph of the changed files"
      renderUnlinked={renderUnlinked}
    />
  );
}
