/** What is read from the moves of a game, on short games anyone can replay (docs/statistics.md). */
import { describe, expect, it } from "vitest";
import { thinkingTimes, movesInTrouble, hasClocks } from "../clocks";
import { readGameFacts, ROLES } from "../facts";

const read = (moves: string, tags: Record<string, string> = {}) => readGameFacts(`${Object.entries(tags).map(([k, v]) => `[${k} "${v}"]\n`).join("")}\n${moves}\n`)!;
const from = (fen: string, moves: string) => read(moves, { SetUp: "1", FEN: fen });

describe("the moves of a game", () => {
  it("smothered mate in six", () => {
    const f = read("1. e4 c6 2. d4 d5 3. Nc3 dxe4 4. Nxe4 Nd7 5. Qe2 Ngf6 6. Nd6# 1-0");
    expect(f).toMatchObject({ plies: 11, moves: 6, end: "mate", matePiece: "knight", smothered: true, phase: "opening", first: "e4", reply: "c6", castled: { white: null, black: null }, checks: { white: 1, black: 0 } });
    expect(f.opening).toContain("Caro-Kann");
    expect(f.eco).toMatch(/^B1/);
    expect(f.pieces.white[ROLES.indexOf("knight")]).toBe(3);
    expect(f.taken).toMatchObject({ white: [1, 0, 0, 0, 0, 0], black: [1, 0, 0, 0, 0, 0] });
  });

  it("castling long, double check, queen given up", () => {
    const f = read("1. e4 c6 2. d4 d5 3. Nc3 dxe4 4. Nxe4 Nf6 5. Qd3 e5 6. dxe5 Qa5+ 7. Bd2 Qxe5 8. O-O-O Nxe4 9. Qd8+ Kxd8 10. Bg5+ Kc7 11. Bd8# 1-0");
    expect(f).toMatchObject({ castled: { white: "long", black: null }, doubleChecks: { white: 1, black: 0 }, matePiece: "bishop", smothered: false, queensOff: null, kingWalk: { white: 0, black: 2 } });
    // Behind only for the last moves.
    expect(f.behind).toEqual({ white: false, black: false });
  });

  it("castling short counts for the king and its square", () => {
    const f = read("1. e4 e5 2. Nf3 Nc6 3. Bb5 a6 4. Ba4 Nf6 5. O-O *");
    expect(f.castled.white).toBe("short");
    expect(f.pieces.white[ROLES.indexOf("king")]).toBe(1);
    expect(f.squares.white[6]).toBe(1); // g1
    expect(f.opening).toContain("Ruy Lopez");
  });

  it("en passant and underpromotion", () => {
    expect(read("1. e4 e6 2. e5 d5 3. exd6 *").enPassant).toEqual({ white: 1, black: 0 });
    expect(read("1. e4 d5 2. exd5 c6 3. dxc6 Nf6 4. cxb7 Nbd7 5. bxa8=N *").promoted).toEqual({ white: ["knight"], black: [] });
  });

  it("stalemate in ten", () => {
    expect(read("1. e3 a5 2. Qh5 Ra6 3. Qxa5 h5 4. h4 Rah6 5. Qxc7 f6 6. Qxd7+ Kf7 7. Qxb7 Qd3 8. Qxb8 Qh7 9. Qxc8 Kg6 10. Qe6 1/2-1/2")).toMatchObject({ end: "stalemate", matePiece: null });
  });

  it("an endgame: at most six pieces besides kings and pawns; its kind", () => {
    const rook = from("4k3/4p3/8/8/8/8/4P3/4KR2 w - - 0 1", "1. Rf3 Kd7 2. Rd3+ Ke6 *");
    expect(rook).toMatchObject({ phase: "endgame", endgame: "rooks", endgamePlies: 4 });
    expect(from("4k3/4p3/8/8/8/8/4P3/4K3 w - - 0 1", "1. Kd2 Kd7 *").endgame).toBe("pawns");
    expect(from("3qk3/8/8/8/8/8/8/3QK3 w - - 0 1", "1. Qxd8+ Kxd8 *")).toMatchObject({ queensOff: 2, checks: { white: 1, black: 0 } });
    // Seven pieces: no endgame yet.
    expect(from("rn2k3/8/8/8/8/8/8/RNBQK2R w - - 0 1", "1. Qd2 Kf7 *").endgame).toBeNull();
  });

  it("behind for at least five moves", () => {
    const shuffle = "1. Kd2 Kd7 2. Ke2 Ke7 3. Kd2 Kd7 4. Ke2 Ke7 5. Kd2 Kd7 6. Ke2 *";
    expect(from("r3k3/8/8/8/8/8/8/4K3 w - - 0 1", shuffle).behind).toEqual({ white: true, black: false });
    expect(from("r3k3/8/8/8/8/8/8/4K3 w - - 0 1", "1. Kd2 Kd7 2. Ke2 Ke7 *").behind.white).toBe(false);
  });

  it("no moves, no facts", () => {
    expect(readGameFacts("")?.plies ?? 0).toBe(0);
  });
});

describe("clock times", () => {
  const moves = "1. e4 {[%clk 0:05:00]} e5 {[%clk 0:05:00]} 2. Nf3 {[%clk 0:04:40]} Nc6 {[%clk 0:04:58]} 3. Bb5 {[%clk 0:00:50]} a6 {[%clk 0:04:50]} *";
  it("thinking time = before + increment − now", () => {
    const f = read(moves, { TimeControl: "300+3" });
    expect(thinkingTimes(f, "white", null)).toEqual([{ move: 2, seconds: 23 }, { move: 3, seconds: 233 }]);
    expect(movesInTrouble(f, "white")).toBe(1);
    expect(movesInTrouble(f, "black")).toBe(0);
  });
  it("without a known increment there is none, but time trouble is", () => {
    const f = read(moves);
    expect(thinkingTimes(f, "white", null)).toEqual([]);
    expect(thinkingTimes(f, "white", 0)[0].seconds).toBe(20);
    expect(hasClocks(f, "white")).toBe(true);
    expect(hasClocks(read("1. e4 *"), "white")).toBe(false);
  });
  it("more time than before is a new period, not a move", () => {
    const f = read("1. e4 {[%clk 0:01:00]} e5 2. Nf3 {[%clk 0:31:00]} *", { TimeControl: "60" });
    expect(thinkingTimes(f, "white", 0)).toEqual([]);
  });
});
