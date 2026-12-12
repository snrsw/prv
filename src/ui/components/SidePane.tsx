import type { ReactNode } from "react";
import { drawerWidth } from "../layout";
import type { SideTab } from "../sidePane";

/**
 * The right-hand side pane: a tab bar (Overview | Chat) over the two tabs'
 * content. Both tabs stay mounted and the hidden one is only `display: none`,
 * so a chat or a Generate run in one is not lost by looking at the other.
 * Without an Overview (`prv <path>` on plain files) the tab bar is not shown.
 */
export function SidePane({
  open,
  tab,
  onTab,
  width,
  drawer,
  overview,
  chat,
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
}) {
  const tabs: { id: SideTab; label: string }[] = [
    ...(overview !== null ? [{ id: "overview" as const, label: "Overview" }] : []),
    { id: "chat", label: "Chat" },
  ];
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
      {overview !== null && (
        <div
          className="side-panel"
          role="tabpanel"
          id="side-panel-overview"
          aria-labelledby="side-tab-overview"
          hidden={tab !== "overview"}
        >
          {overview}
        </div>
      )}
      <div
        className="side-panel"
        role="tabpanel"
        id="side-panel-chat"
        aria-labelledby={tabs.length > 1 ? "side-tab-chat" : undefined}
        hidden={tab !== "chat"}
      >
        {chat}
      </div>
    </aside>
  );
}
