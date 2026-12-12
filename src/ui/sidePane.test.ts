import { describe, expect, test } from "bun:test";
import { availableTab, togglePane, toggleSideTab } from "./sidePane";

describe("toggleSideTab", () => {
  test("opens a closed pane on the asked tab", () => {
    expect(toggleSideTab({ open: false, tab: "chat" }, "overview")).toEqual({
      open: true,
      tab: "overview",
    });
  });

  test("asking for the showing tab closes the pane and keeps the tab", () => {
    expect(toggleSideTab({ open: true, tab: "chat" }, "chat")).toEqual({
      open: false,
      tab: "chat",
    });
  });

  test("asking for the other tab switches without closing", () => {
    expect(toggleSideTab({ open: true, tab: "overview" }, "chat")).toEqual({
      open: true,
      tab: "chat",
    });
  });
});

describe("togglePane", () => {
  test("opens and closes the pane, keeping the last tab", () => {
    expect(togglePane({ open: false, tab: "overview" })).toEqual({ open: true, tab: "overview" });
    expect(togglePane({ open: true, tab: "chat" })).toEqual({ open: false, tab: "chat" });
  });
});

describe("availableTab", () => {
  test("falls back to Chat when there is no Overview", () => {
    expect(availableTab("overview", false)).toBe("chat");
    expect(availableTab("overview", true)).toBe("overview");
    expect(availableTab("chat", false)).toBe("chat");
  });

  test("the Symbol tab falls back until a name has been clicked", () => {
    expect(availableTab("symbol", true)).toBe("overview");
    expect(availableTab("symbol", false)).toBe("chat");
    expect(availableTab("symbol", true, true)).toBe("symbol");
  });
});
