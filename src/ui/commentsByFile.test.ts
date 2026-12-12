import { expect, test } from "bun:test";
import type { Comment } from "../shared/comments";
import { groupCommentsByFile } from "./commentsByFile";

const c = (id: string, file: string): Comment =>
  ({
    id,
    file,
    start: { old: null, new: 1 },
    end: { old: null, new: 1 },
    status: "open",
    messages: [],
  }) as unknown as Comment;

test("groups comments by file in order", () => {
  const a1 = c("1", "a"),
    b1 = c("2", "b"),
    a2 = c("3", "a");
  const out = groupCommentsByFile([a1, b1, a2], new Map());
  expect(out.get("a")).toEqual([a1, a2]);
  expect(out.get("b")).toEqual([b1]);
  expect(out.has("z")).toBe(false);
});

test("reuses the previous array for an unchanged file", () => {
  const a1 = c("1", "a"),
    b1 = c("2", "b");
  const first = groupCommentsByFile([a1, b1], new Map());
  const b2 = { ...b1, status: "resolved" } as Comment;
  const second = groupCommentsByFile([a1, b2], first);
  expect(second.get("a")).toBe(first.get("a")!);
  expect(second.get("b")).not.toBe(first.get("b")!);
  expect(second.get("b")).toEqual([b2]);
});

test("a file that gains a comment gets a new array", () => {
  const a1 = c("1", "a"),
    a2 = c("2", "a");
  const first = groupCommentsByFile([a1], new Map());
  const second = groupCommentsByFile([a1, a2], first);
  expect(second.get("a")).not.toBe(first.get("a")!);
});
