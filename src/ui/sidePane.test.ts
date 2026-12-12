import { describe, expect, test } from "bun:test";
import {
  availableTab,
  descriptionSummary,
  SUMMARY_MAX,
  togglePane,
  toggleSideTab,
} from "./sidePane";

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
});

describe("descriptionSummary", () => {
  test("takes the first prose line, not the template heading", () => {
    expect(descriptionSummary("## Aim\n\nMake the **topbar** easier to scan.\n\n## More")).toBe(
      "Make the topbar easier to scan.",
    );
  });

  test("skips code fences and diagrams", () => {
    const md = "## Change map\n\n```mermaid\ngraph TD\n  A-->B\n```\n\nThe pane gains tabs.";
    expect(descriptionSummary(md)).toBe("The pane gains tabs.");
  });

  test("keeps link text and drops list, quote and code marks", () => {
    expect(descriptionSummary("- See [the issue](https://x/1) for `why`")).toBe(
      "See the issue for why",
    );
    expect(descriptionSummary("> Quoted aim")).toBe("Quoted aim");
  });

  test("skips tables and rules", () => {
    expect(descriptionSummary("| a | b |\n|---|---|\n---\nAfter the table.")).toBe(
      "After the table.",
    );
  });

  test("falls back to the first heading when there is no prose", () => {
    expect(descriptionSummary("# Only a title\n\n```\ncode\n```")).toBe("Only a title");
  });

  test("is empty for an empty description", () => {
    expect(descriptionSummary("   \n")).toBe("");
  });

  test("cuts a long line with an ellipsis", () => {
    const out = descriptionSummary("word ".repeat(100));
    expect(out.length).toBeLessThanOrEqual(SUMMARY_MAX);
    expect(out.endsWith("…")).toBe(true);
  });
});
