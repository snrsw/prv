import type { ReactNode } from "react";
import { drawerWidth } from "../layout";
import type { SideTab } from "../sidePane";

/**
 * The right-hand side pane: a tab bar (Overview | Chat | Symbol) over the
 * tabs' content. Every tab stays mounted and the hidden ones are only
 * `display: none`, so a chat or a Generate run in one is not lost by looking
 * at another. With a single tab (`prv <path>` on plain files, before any name
 * is clicked) the tab bar is not shown.
 */
export function SidePane({
  open,
  tab,
  onTab,
  width,
  drawer,
  overview,
  chat,
  symbol,
}: {
  open: boolean;
  tab: SideTab;
  onTab: (tab: SideTab) => void;
  width: number;
  /** Compact layout (#60): the pane floats over the diff instead of beside it. */
  drawer: boolean;
  /** The Overview tab's content; null when there is no Overview. */
  overview: ReactNode | null;
  chat: ReactNode;
  /** The Symbol tab's content; null until a name has been clicked. */
  symbol: ReactNode | null;
}) {
  const panels: { id: SideTab; label: string; content: ReactNode | null }[] = [
    { id: "overview", label: "Overview", content: overview },
    { id: "chat", label: "Chat", content: chat },
    { id: "symbol", label: "Symbol", content: symbol },
  ];
  const tabs = panels.filter((p) => p.content !== null);
  return (
    <aside
      className={"chat-panel" + (drawer ? " is-drawer" : "")}
      style={
        drawer
          ? { display: open ? "flex" : "none", width: drawerWidth(width) }
          : { display: open ? "flex" : "none", flexBasis: width }
      }
    >
      {tabs.length > 1 && (
        <div className="side-tabs" role="tablist" aria-label="Side pane">
          {tabs.map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              id={`side-tab-${t.id}`}
              aria-selected={tab === t.id}
              aria-controls={`side-panel-${t.id}`}
              className={"side-tab" + (tab === t.id ? " is-active" : "")}
              onClick={() => onTab(t.id)}
            >
              {t.label}
            </button>
          ))}
        </div>
      )}
      {tabs.map((t) => (
        <div
          key={t.id}
          className="side-panel"
          role="tabpanel"
          id={`side-panel-${t.id}`}
          aria-labelledby={tabs.length > 1 ? `side-tab-${t.id}` : undefined}
          hidden={tab !== t.id}
        >
          {t.content}
        </div>
      ))}
    </aside>
  );
}
