import { describe, expect, it } from "vitest";
import { gamesWithoutBoard } from "../livechess/boards";

const START = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR";
const E4 = "rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR";
const END = "8/8/4k3/8/8/4K3/4P3/8";
const board = (placement: string, state = "ACTIVE") => ({ state, board: placement });
const games = (...fens: string[]) => new Map(fens.map((fen, i) => [`g${i + 1}`, () => fen]));
const lost = (...args: Parameters<typeof gamesWithoutBoard>) => [...gamesWithoutBoard(...args)];

describe("gamesWithoutBoard", () => {
  it("claims nothing while there are as many boards as games, or no boards at all", () => {
    expect(lost([board(START), board(E4)], games(END, E4))).toEqual([]);
    expect(lost([], games(END))).toEqual([]);
    expect(lost(null, games(END))).toEqual([]);
  });
  it("names the game whose position stands on no connected board, whichever way round", () => {
    expect(lost([board(E4), board(END, "INACTIVE")], games(E4, END))).toEqual(["g2"]);
    expect(lost([board([...E4].reverse().join(""))], games(START.replace("8/8", "8/7p"), E4))).toEqual(["g1"]);
  });
  it("names every game once all boards are gone", () => {
    expect(lost([board(E4, "INACTIVE"), board(END, "INACTIVE")], games(E4, END))).toEqual(["g1", "g2"]);
  });
});
