import { describe, expect, it } from "vitest";
import { MAX_STEPS, moveOn, slidesBetween, stepOn, stillAt } from "../board-motion";
import { replayGame } from "../replay";

const fens = (moves: string, headers = "") => {
  const { startFen, plies } = replayGame(`${headers}\n${moves} *`);
  return [startFen, ...plies.map((p) => p.fen)];
};
const last = (moves: string, headers?: string) => slidesBetween(...(fens(moves, headers).slice(-2) as [string, string]));

describe("slidesBetween", () => {
  it("names the piece that moved: step, capture, en passant", () => {
    expect(last("1. e4")).toEqual([{ from: "e2", to: "e4" }]);
    expect(last("1. e4 d5 2. exd5")).toEqual([{ from: "e4", to: "d5" }]);
    expect(last("1. e4 a6 2. e5 d5 3. exd6")).toEqual([{ from: "e5", to: "d6" }]);
  });
  it("moves king and rook when castling, in Chess960 too", () => {
    expect(last("1. e4 e5 2. Nf3 Nf6 3. Bc4 Bc5 4. O-O")?.sort((a, b) => a.from.localeCompare(b.from))).toEqual([{ from: "e1", to: "g1" }, { from: "h1", to: "f1" }]);
    const swap = last("1. O-O", '[SetUp "1"]\n[FEN "4k3/8/8/8/8/8/8/5KR1 w G - 0 1"]\n[Variant "Chess960"]');
    expect(swap?.sort((a, b) => a.from.localeCompare(b.from))).toEqual([{ from: "f1", to: "g1" }, { from: "g1", to: "f1" }]);
  });
  it("lets the pawn become the piece, and turn back", () => {
    const [before, after] = ["4k3/P7/8/8/8/8/8/4K3 w - - 0 1", "Q3k3/8/8/8/8/8/8/4K3 b - - 0 1"];
    expect(slidesBetween(before, after)).toEqual([{ from: "a7", to: "a8" }]);
    expect(slidesBetween(after, before)).toEqual([{ from: "a8", to: "a7" }]);
  });
  it("gives up when it is not one move", () => {
    const g = fens("1. e4 e5 2. Nf3 Nc6 3. Bb5 a6 4. Ba4");
    expect(slidesBetween(g[0], g[7])).toBeNull();
    expect(slidesBetween(g[3], g[3])).toBeNull();
  });
});

describe("moveOn", () => {
  const g = fens("1. e4 e5 2. Nf3 Nc6 3. Bb5 a6 4. Ba4 Nf6 5. O-O");
  it("glides one move, and plays several quickly one after the other", () => {
    expect(moveOn(stillAt(g[0]), g[1])).toMatchObject({ shown: g[1], ms: 200, next: [] });
    let m = moveOn(stillAt(g[0]), g[3], g.slice(0, 4));
    expect(m).toMatchObject({ shown: g[1], ms: 120, target: g[3] });
    m = stepOn(stepOn(m));
    expect(m).toMatchObject({ shown: g[3], next: [] });
    expect(m.slides).toEqual([{ from: "g1", to: "f3" }]);
  });
  it("appends a move that arrives while others are still played", () => {
    const m = moveOn(moveOn(stillAt(g[0]), g[2], g.slice(0, 3)), g[3], g.slice(0, 4));
    expect([m.shown, ...m.next]).toEqual([g[2], g[3]]);
  });
  it("jumps for too many moves, a takeback and a correction", () => {
    expect(g.length).toBeGreaterThan(MAX_STEPS + 1);
    expect(moveOn(stillAt(g[0]), g[9], g)).toEqual(stillAt(g[9]));
    expect(moveOn(stillAt(g[6]), g[2], g.slice(0, 3))).toEqual(stillAt(g[2]));
  });
  it("is not disturbed by other counters of the same position", () => {
    const m = stillAt(g[1]);
    expect(moveOn(m, g[1].replace(/ \d+ \d+$/, " 9 9")).slides).toEqual([]);
  });
});
