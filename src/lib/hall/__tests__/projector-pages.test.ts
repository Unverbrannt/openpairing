import { pagedLayout, projectorLayout, rowPages } from "../projector-layout";

const pairing = (id: number) => ({ kind: "pairing", id: String(id) });
const group = (id: string) => ({ kind: "group", id });
const list = (n: number) => Array.from({ length: n }, (_, i) => pairing(i + 1));
const fixed = { board: 1.7, result: 2.7 };

describe("rowPages", () => {
  it("keeps every row, at most so many on a page", () => {
    const pages = rowPages(list(23), 10);
    expect(pages.map((p) => p.length)).toEqual([10, 10, 3]);
    expect(pages.flat()).toEqual(list(23));
  });
  it("names the group again on the next page, and never leaves it alone at the end", () => {
    const rows = [group("A"), ...list(5), group("B"), pairing(6), pairing(7)];
    expect(rowPages(rows, 4).map((p) => p.map((r) => r.id))).toEqual([["A", "1", "2", "3"], ["A", "4", "5"], ["B", "6", "7"]]);
  });
});

describe("pagedLayout", () => {
  it("one page while it can be read, more when the font would be too small", () => {
    const names = Array.from({ length: 400 }, () => 8);
    expect(pagedLayout(list(20), names, fixed, 1860, 960, 26).pages).toHaveLength(1);
    const many = pagedLayout(list(200), names, fixed, 1860, 960, 26);
    expect(many.pages.length).toBeGreaterThan(1);
    expect(many.layout.fontSize).toBeGreaterThanOrEqual(26);
    expect(many.pages.flat()).toHaveLength(200);
    expect(projectorLayout(200, names, fixed, 1860, 960).fontSize).toBeLessThan(26);
  });
  it("ends on a screen too small for anything", () => {
    expect(pagedLayout(list(30), [8], fixed, 10, 10, 26).pages.flat()).toHaveLength(30);
  });
});
