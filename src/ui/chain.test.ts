import { describe, expect, test } from "bun:test";
import { chainOf } from "./chain";

const e = (from: string, to: string) => ({ from, to });
const keys = (s: Set<{ from: string; to: string }>) =>
  [...s].map((x) => `${x.from}>${x.to}`).sort();

describe("chainOf", () => {
  // A → B → C → D, with X → C (another caller of C) and B → Y.
  const edges = [e("A", "B"), e("B", "C"), e("C", "D"), e("X", "C"), e("B", "Y")];

  test("the whole chain through the focus, both ways", () => {
    const c = chainOf(edges, "B");
    expect([...c.nodes].sort()).toEqual(["A", "C", "D", "Y"]);
    expect([...c.direct].sort()).toEqual(["A", "C", "Y"]);
    expect(keys(c.edges)).toEqual(["A>B", "B>C", "B>Y", "C>D"]);
  });

  test("leaves out nodes linked only through a shared neighbour", () => {
    // X calls C too, but X is neither upstream nor downstream of B.
    expect(chainOf(edges, "B").nodes.has("X")).toBe(false);
    // From C, both callers are upstream.
    expect([...chainOf(edges, "C").nodes].sort()).toEqual(["A", "B", "D", "X"]);
  });

  test("cycles end, and the focus is not its own chain node", () => {
    const c = chainOf([e("A", "B"), e("B", "A"), e("B", "C")], "A");
    expect([...c.nodes].sort()).toEqual(["B", "C"]);
    expect(keys(c.edges)).toEqual(["A>B", "B>A", "B>C"]);
  });

  test("an isolated focus has an empty chain", () => {
    const c = chainOf(edges, "Z");
    expect(c.nodes.size).toBe(0);
    expect(c.edges.size).toBe(0);
  });
});
