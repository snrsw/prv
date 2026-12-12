import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { FileDiff, FileTotals, Status } from "../types";
import type { FileUiState } from "../useFileUiState";
import { subtreeOpenCount } from "../progress";
import { fileTotals } from "../totals";
import { buildDepForest, type DepNode } from "../depForest";
import { splitPath } from "../paths";
import { useDeps, useFetched, type DepsState, type Fetched } from "../useDeps";
import {
  readFileView,
  readLinkMode,
  writeFileView,
  writeLinkMode,
  type FileView,
  type LinkMode,
  type LinkView,
} from "../fileView";
import { buildCallForest } from "../callForest";
import type { CallGraph as CallGraphData, FnNode } from "../../shared/calls";
import { StatusIcon } from "./StatusIcon";
import { DiffStat } from "./DiffStat";
import { DepGraph } from "./DepGraph";
import { CallGraph } from "./CallGraph";
import { CheckIcon, ChevronDown, ChevronRight } from "./icons";

type DirNode = { kind: "dir"; name: string; path: string; children: TreeNode[] };
type FileNode = { kind: "file"; name: string; path: string; oldPath?: string; status: Status };
type TreeNode = DirNode | FileNode;

function buildTree(files: FileDiff[]): TreeNode[] {
  const root: TreeNode[] = [];
  for (const file of files) {
    const parts = file.path.split("/").filter((p) => p.length > 0);
    let cursor = root;
    for (let i = 0; i < parts.length; i++) {
      const name = parts[i]!;
      const isLast = i === parts.length - 1;
      if (isLast) {
        cursor.push(fileNode(file, name));
        continue;
      }
      const existing = cursor.find((n) => n.kind === "dir" && n.name === name);
      if (existing && existing.kind === "dir") {
        cursor = existing.children;
        continue;
      }
      const dir: DirNode = {
        kind: "dir",
        name,
        path: parts.slice(0, i + 1).join("/"),
        children: [],
      };
      cursor.push(dir);
      cursor = dir.children;
    }
  }
  return root.map(collapseSingleChildDirs);
}

function fileNode(file: FileDiff, name: string): FileNode {
  return {
    kind: "file",
    name,
    path: file.path,
    ...(file.oldPath ? { oldPath: file.oldPath } : {}),
    status: file.status,
  };
}

function collapseSingleChildDirs(node: TreeNode): TreeNode {
  if (node.kind !== "dir") return node;
  const children = node.children.map(collapseSingleChildDirs);
  if (children.length === 1) {
    const only = children[0]!;
    if (only.kind === "dir") {
      return {
        kind: "dir",
        name: `${node.name}/${only.name}`,
        path: only.path,
        children: only.children,
      };
    }
  }
  return { ...node, children };
}

/** Per-row review progress: the diffstat, open comments, and the Viewed mark. */
type RowMeta = {
  totals: Record<string, FileTotals>;
  openByFile: Record<string, number>;
  ui: FileUiState;
};

export function FileTree({
  files,
  depsUrl,
  callsUrl,
  onSelect,
  onSelectLine,
  activePath,
  openByFile,
  ui,
}: {
  files: FileDiff[];
  /** `/api/deps` for the loaded mode: import edges among `files`. */
  depsUrl: string;
  /** `/api/calls` for the loaded mode: the call graph of the changed functions. */
  callsUrl: string;
  onSelect: (path: string) => void;
  /** Jump to a line of a changed file (the Calls view's boxes). */
  onSelectLine: (path: string, line: number) => void;
  activePath: string | null;
  /** Open comment count per file path (any source). */
  openByFile: Record<string, number>;
  ui: FileUiState;
}) {
  const [filter, setFilter] = useState("");
  const [view, setView] = useState<FileView>(readFileView);
  const chooseView = (v: FileView) => {
    setView(v);
    writeFileView(v);
  };
  const [modes, setModes] = useState<Record<LinkView, LinkMode>>(() => ({
    deps: readLinkMode("deps"),
    calls: readLinkMode("calls"),
  }));
  const chooseMode = (v: LinkView) => (m: LinkMode) => {
    setModes((s) => ({ ...s, [v]: m }));
    writeLinkMode(v, m);
  };
  const deps = useDeps(depsUrl, files, view === "deps");
  const calls = useFetched<CallGraphData>(callsUrl, files, view === "calls");
  const filtered = useMemo(() => {
    const q = filter.trim().toLowerCase();
    if (!q) return files;
    return files.filter((f) => f.path.toLowerCase().includes(q));
  }, [files, filter]);
  const filteredPaths = useMemo(() => new Set(filtered.map((f) => f.path)), [filtered]);
  const tree = useMemo(() => buildTree(filtered), [filtered]);
  const totals = useMemo(
    () => Object.fromEntries(files.map((f) => [f.path, fileTotals(f)])),
    [files],
  );
  const meta: RowMeta = useMemo(() => ({ totals, openByFile, ui }), [totals, openByFile, ui]);

  return (
    <>
      <div className="sidebar-search">
        <input
          type="search"
          placeholder="Filter files…"
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
        />
        <div className="file-view-toggle" role="group" aria-label="File list view">
          <button
            type="button"
            aria-pressed={view === "tree"}
            title="Group files by directory"
            onClick={() => chooseView("tree")}
          >
            Tree
          </button>
          <button
            type="button"
            aria-pressed={view === "deps"}
            title="Show how the changed files import each other"
            onClick={() => chooseView("deps")}
          >
            Deps
          </button>
          <button
            type="button"
            aria-pressed={view === "calls"}
            title="Show how the changed functions call each other"
            onClick={() => chooseView("calls")}
          >
            Calls
          </button>
        </div>
      </div>
      {view === "calls" ? (
        <>
          <ModeToggle view="calls" mode={modes.calls} onChange={chooseMode("calls")} />
          <CallsView
            calls={calls}
            mode={modes.calls}
            paths={filteredPaths}
            activePath={activePath}
            onSelectLine={onSelectLine}
            onSelect={onSelect}
          />
        </>
      ) : view === "deps" ? (
        <>
          <ModeToggle view="deps" mode={modes.deps} onChange={chooseMode("deps")} />
          {modes.deps === "graph" ? (
            <GraphView
              files={filtered}
              deps={deps}
              onSelect={onSelect}
              activePath={activePath}
              meta={meta}
            />
          ) : (
            <DepList
              files={filtered}
              deps={deps}
              onSelect={onSelect}
              activePath={activePath}
              meta={meta}
            />
          )}
        </>
      ) : (
        <ul className="file-tree">
          {tree.map((node) => (
            <TreeItem
              key={node.path}
              node={node}
              onSelect={onSelect}
              activePath={activePath}
              depth={0}
              meta={meta}
            />
          ))}
        </ul>
      )}
    </>
  );
}

function TreeItem({
  node,
  onSelect,
  activePath,
  depth,
  meta,
}: {
  node: TreeNode;
  onSelect: (path: string) => void;
  activePath: string | null;
  depth: number;
  meta: RowMeta;
}) {
  const [expanded, setExpanded] = useState(true);

  if (node.kind === "file") {
    return (
      <FileRow
        node={node}
        active={activePath === node.path}
        depth={depth}
        meta={meta}
        onSelect={onSelect}
      />
    );
  }

  const open = subtreeOpenCount(meta.openByFile, node.path);
  return (
    <li>
      <button
        type="button"
        className="tree-row dir"
        style={{ paddingLeft: 8 + depth * 14 }}
        onClick={() => setExpanded((e) => !e)}
        aria-expanded={expanded}
      >
        <span className="tree-chevron">
          {expanded ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
        </span>
        <FolderIcon />
        <span className="tree-name">{node.name}</span>
        {open > 0 && (
          <span className="tree-row-meta">
            <span className="tree-badge tree-badge-dir" title={openTitle(open)}>
              {open}
            </span>
          </span>
        )}
      </button>
      {expanded && (
        <ul>
          {node.children.map((child) => (
            <TreeItem
              key={child.path}
              node={child}
              onSelect={onSelect}
              activePath={activePath}
              depth={depth + 1}
              meta={meta}
            />
          ))}
        </ul>
      )}
    </li>
  );
}

/**
 * The Deps view: each changed file nested under the changed files that import
 * it, then the files with no import relation under "Unlinked".
 */
function DepList({
  files,
  deps,
  onSelect,
  activePath,
  meta,
}: {
  files: FileDiff[];
  deps: DepsState;
  onSelect: (path: string) => void;
  activePath: string | null;
  meta: RowMeta;
}) {
  const nodes = useMemo(() => new Map(files.map((f) => [f.path, fileNode(f, f.path)])), [files]);
  const forest = useMemo(
    () => (deps.kind === "ready" ? buildDepForest([...nodes.keys()], deps.edges) : null),
    [nodes, deps],
  );
  if (deps.kind === "loading") return <div className="sidebar-empty">reading imports…</div>;
  if (deps.kind === "error") return <div className="sidebar-empty error">{deps.message}</div>;
  if (!forest) return null;

  return (
    <ul className="file-tree">
      {forest.roots.map((n) => (
        <DepItem
          key={n.path}
          node={n}
          nodes={nodes}
          onSelect={onSelect}
          activePath={activePath}
          depth={0}
          meta={meta}
        />
      ))}
      {forest.unlinked.length > 0 && (
        <li>
          <UnlinkedSection
            paths={forest.unlinked}
            onlyThese={forest.roots.length === 0}
            nodes={nodes}
            onSelect={onSelect}
            activePath={activePath}
            meta={meta}
          />
        </li>
      )}
    </ul>
  );
}

/** Files with no import to or from another changed file, shared by the Deps and Graph views. */
function UnlinkedSection({
  paths,
  onlyThese,
  nodes,
  onSelect,
  activePath,
  meta,
}: {
  paths: string[];
  /** No file is linked at all: say so instead of "Unlinked". */
  onlyThese: boolean;
  nodes: Map<string, FileNode>;
  onSelect: (path: string) => void;
  activePath: string | null;
  meta: RowMeta;
}) {
  return (
    <>
      <div className="tree-section" title="No imports to or from other changed files">
        {onlyThese ? "No imports between changed files" : "Unlinked"}
      </div>
      <ul className="file-tree-flat">
        {paths.map((p) => (
          <FileRow
            key={p}
            node={nodes.get(p)!}
            active={activePath === p}
            depth={0}
            meta={meta}
            onSelect={onSelect}
            showDir
          />
        ))}
      </ul>
    </>
  );
}

const MODE_TITLE: Record<LinkView, Record<LinkMode, string>> = {
  deps: {
    graph: "Draw the imports as boxes and arrows",
    tree: "Nest each file under the changed files that import it",
  },
  calls: {
    graph: "Draw the calls as boxes and arrows, grouped by file",
    tree: "Nest each function under the changed functions that call it",
  },
};

/** The Graph | Tree switch at the top of the Deps and Calls views. */
function ModeToggle({
  view,
  mode,
  onChange,
}: {
  view: LinkView;
  mode: LinkMode;
  onChange: (mode: LinkMode) => void;
}) {
  return (
    <div
      className="file-view-toggle link-mode-toggle"
      role="group"
      aria-label={view === "deps" ? "Import layout" : "Call layout"}
    >
      {(["graph", "tree"] as const).map((m) => (
        <button
          key={m}
          type="button"
          aria-pressed={mode === m}
          title={MODE_TITLE[view][m]}
          onClick={() => onChange(m)}
        >
          {m === "graph" ? "Graph" : "Tree"}
        </button>
      ))}
    </div>
  );
}

/** The Calls view: the call graph of the changed functions in the files the filter keeps. */
function CallsView({
  calls,
  mode,
  paths,
  activePath,
  onSelectLine,
  onSelect,
}: {
  calls: Fetched<CallGraphData>;
  mode: LinkMode;
  paths: Set<string>;
  activePath: string | null;
  onSelectLine: (path: string, line: number) => void;
  onSelect: (path: string) => void;
}) {
  const graph = useMemo(() => {
    if (calls.kind !== "ready") return null;
    const nodes = calls.data.nodes.filter((n) => paths.has(n.path));
    const kept = new Set(nodes.map((n) => n.id));
    return { nodes, edges: calls.data.edges.filter((e) => kept.has(e.from) && kept.has(e.to)) };
  }, [calls, paths]);
  if (calls.kind === "loading") return <div className="sidebar-empty">reading functions…</div>;
  if (calls.kind === "error") return <div className="sidebar-empty error">{calls.message}</div>;
  return (
    <>
      {mode === "tree" ? (
        <CallTree graph={graph!} activePath={activePath} onSelect={onSelectLine} />
      ) : (
        <CallGraph
          graph={graph!}
          activePath={activePath}
          onSelect={onSelectLine}
          onSelectFile={onSelect}
        />
      )}
    </>
  );
}

/**
 * The Calls view's Tree mode: each function nested under the changed
 * functions that call it, so a row's indent is its depth in the call chain.
 */
function CallTree({
  graph,
  activePath,
  onSelect,
}: {
  graph: CallGraphData;
  activePath: string | null;
  onSelect: (path: string, line: number) => void;
}) {
  const fns = useMemo(() => new Map(graph.nodes.map((n) => [n.id, n])), [graph]);
  const forest = useMemo(() => buildCallForest(graph), [graph]);
  if (graph.nodes.length === 0) return <div className="sidebar-empty">No changed functions.</div>;
  return (
    <ul className="file-tree call-tree">
      {forest.roots.map((n) => (
        <CallItem
          key={n.path}
          node={n}
          fns={fns}
          activePath={activePath}
          onSelect={onSelect}
          depth={0}
        />
      ))}
      {forest.unlinked.length > 0 && (
        <li>
          <div className="tree-section" title="No calls to or from other changed functions">
            {forest.roots.length === 0 ? "No calls between changed functions" : "Unlinked"}
          </div>
          <ul className="file-tree-flat">
            {forest.unlinked.map((id) => (
              <CallRow
                key={id}
                fn={fns.get(id)!}
                active={fns.get(id)!.path === activePath}
                depth={0}
                onSelect={onSelect}
              />
            ))}
          </ul>
        </li>
      )}
    </ul>
  );
}

function CallItem({
  node,
  fns,
  activePath,
  onSelect,
  depth,
}: {
  node: DepNode;
  fns: Map<string, FnNode>;
  activePath: string | null;
  onSelect: (path: string, line: number) => void;
  depth: number;
}) {
  const [expanded, setExpanded] = useState(true);
  const fn = fns.get(node.path)!;
  const hasChildren = node.children.length > 0;
  return (
    <li>
      <CallRow
        fn={fn}
        active={fn.path === activePath}
        depth={depth}
        onSelect={onSelect}
        echo={node.repeat ? "repeat" : node.cycle ? "cycle" : undefined}
        chevron={
          hasChildren ? (
            <span
              className="tree-chevron tree-chevron-toggle"
              role="button"
              aria-label={expanded ? "Collapse calls" : "Expand calls"}
              aria-expanded={expanded}
              onClick={(e) => {
                e.stopPropagation();
                setExpanded((x) => !x);
              }}
            >
              {expanded ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
            </span>
          ) : undefined
        }
      />
      {hasChildren && expanded && (
        <ul>
          {node.children.map((child) => (
            <CallItem
              key={child.path}
              node={child}
              fns={fns}
              activePath={activePath}
              onSelect={onSelect}
              depth={depth + 1}
            />
          ))}
        </ul>
      )}
    </li>
  );
}

const CALL_ECHO_TITLE = { repeat: " (listed above with its calls)", cycle: " (call cycle)" };

function CallRow({
  fn,
  active,
  depth,
  onSelect,
  echo,
  chevron,
}: {
  fn: FnNode;
  /** In the active file. */
  active: boolean;
  depth: number;
  onSelect: (path: string, line: number) => void;
  echo?: "repeat" | "cycle";
  chevron?: ReactNode;
}) {
  const { name: file } = splitPath(fn.path);
  return (
    <li>
      <button
        type="button"
        className={`tree-row file call-row ${active && !echo ? "active-file" : ""} ${echo ? "echo" : ""}`}
        style={{ paddingLeft: 8 + depth * 14 }}
        title={`${fn.name} — ${fn.path}:${fn.line}` + (echo ? CALL_ECHO_TITLE[echo] : "")}
        onClick={() => onSelect(fn.path, fn.line)}
      >
        {chevron ?? <span className="tree-chevron" aria-hidden="true" />}
        <span className="tree-name">
          <span className="call-row-name">{fn.name}</span>
          <span className="tree-dir">{`${file}:${fn.line}`}</span>
        </span>
        {echo && (
          <span className="tree-row-meta">
            <span className="tree-echo" aria-hidden="true">
              {echo === "cycle" ? "⟲" : "↑"}
            </span>
          </span>
        )}
      </button>
    </li>
  );
}

/** The Graph view, with the Unlinked list under it. */
function GraphView({
  files,
  deps,
  onSelect,
  activePath,
  meta,
}: {
  files: FileDiff[];
  deps: DepsState;
  onSelect: (path: string) => void;
  activePath: string | null;
  meta: RowMeta;
}) {
  const nodes = useMemo(() => new Map(files.map((f) => [f.path, fileNode(f, f.path)])), [files]);
  if (deps.kind === "loading") return <div className="sidebar-empty">reading imports…</div>;
  if (deps.kind === "error") return <div className="sidebar-empty error">{deps.message}</div>;
  return (
    <DepGraph
      files={files}
      edges={deps.edges}
      activePath={activePath}
      onSelect={onSelect}
      ui={meta.ui}
      openByFile={meta.openByFile}
      renderUnlinked={(paths) => (
        <div className="file-tree">
          <UnlinkedSection
            paths={paths}
            onlyThese={paths.length === files.length}
            nodes={nodes}
            onSelect={onSelect}
            activePath={activePath}
            meta={meta}
          />
        </div>
      )}
    />
  );
}

function DepItem({
  node,
  nodes,
  onSelect,
  activePath,
  depth,
  meta,
}: {
  node: DepNode;
  nodes: Map<string, FileNode>;
  onSelect: (path: string) => void;
  activePath: string | null;
  depth: number;
  meta: RowMeta;
}) {
  const [expanded, setExpanded] = useState(true);
  const hasChildren = node.children.length > 0;
  return (
    <li>
      <FileRow
        node={nodes.get(node.path)!}
        active={activePath === node.path}
        depth={depth}
        meta={meta}
        onSelect={onSelect}
        showDir
        echo={node.repeat ? "repeat" : node.cycle ? "cycle" : undefined}
        chevron={
          hasChildren ? (
            <span
              className="tree-chevron tree-chevron-toggle"
              role="button"
              aria-label={expanded ? "Collapse imports" : "Expand imports"}
              aria-expanded={expanded}
              onClick={(e) => {
                e.stopPropagation();
                setExpanded((x) => !x);
              }}
            >
              {expanded ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
            </span>
          ) : undefined
        }
      />
      {hasChildren && expanded && (
        <ul>
          {node.children.map((child) => (
            <DepItem
              key={child.path}
              node={child}
              nodes={nodes}
              onSelect={onSelect}
              activePath={activePath}
              depth={depth + 1}
              meta={meta}
            />
          ))}
        </ul>
      )}
    </li>
  );
}

function openTitle(n: number): string {
  return `${n} open comment${n === 1 ? "" : "s"}`;
}

const ECHO_TITLE = { repeat: " (listed above with its imports)", cycle: " (import cycle)" };

function FileRow({
  node,
  active,
  depth,
  meta,
  onSelect,
  showDir = false,
  echo,
  chevron,
}: {
  node: FileNode;
  active: boolean;
  depth: number;
  meta: RowMeta;
  onSelect: (path: string) => void;
  /** Deps view: no directory row sits above, so the path's directory follows the name. */
  showDir?: boolean;
  /** Deps view: a second row for a file already listed above, or one closing an import cycle. */
  echo?: "repeat" | "cycle";
  chevron?: ReactNode;
}) {
  const rowRef = useRef<HTMLButtonElement>(null);
  const open = meta.openByFile[node.path] ?? 0;
  const viewed = meta.ui[node.path]?.viewed === true;
  const totals = meta.totals[node.path];
  const { dir, name } = showDir ? splitPath(node.path) : { dir: "", name: node.name };
  const highlighted = active && !echo;

  // Scroll-spy moves the selection while the reader is far from the sidebar;
  // keep the row in view there. After a click the row is already visible,
  // so "nearest" makes this a no-op. An echo row leaves that to the full row.
  useEffect(() => {
    if (highlighted) rowRef.current?.scrollIntoView({ block: "nearest" });
  }, [highlighted]);

  return (
    <li>
      <button
        ref={rowRef}
        type="button"
        className={`tree-row file ${highlighted ? "active" : ""} ${viewed ? "viewed" : ""} ${echo ? "echo" : ""}`}
        style={{ paddingLeft: 8 + depth * 14 }}
        title={
          (node.oldPath ? `${node.oldPath} → ${node.path}` : node.path) +
          (echo ? ECHO_TITLE[echo] : "")
        }
        onClick={() => onSelect(node.path)}
      >
        {chevron ?? <span className="tree-chevron" aria-hidden="true" />}
        <StatusIcon status={node.status} size={16} />
        <span className="tree-name">
          {name}
          {dir && <span className="tree-dir">{dir.replace(/\/$/, "")}</span>}
        </span>
        <span className="tree-row-meta">
          {echo && (
            <span className="tree-echo" aria-hidden="true">
              {echo === "cycle" ? "⟲" : "↑"}
            </span>
          )}
          {open > 0 && (
            <span className="tree-badge" title={openTitle(open)}>
              {open}
            </span>
          )}
          {totals && <DiffStat totals={totals} />}
          {viewed && (
            <span className="tree-viewed" title="Viewed">
              <CheckIcon size={12} />
            </span>
          )}
        </span>
      </button>
    </li>
  );
}

function FolderIcon() {
  return (
    <span className="tree-icon tree-icon-dir">
      <svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
        <path d="M1.75 1A1.75 1.75 0 0 0 0 2.75v10.5C0 14.216.784 15 1.75 15h12.5A1.75 1.75 0 0 0 16 13.25v-8.5A1.75 1.75 0 0 0 14.25 3H7.5a.25.25 0 0 1-.2-.1L6.1 1.4A1.748 1.748 0 0 0 4.7 1H1.75z" />
      </svg>
    </span>
  );
}
