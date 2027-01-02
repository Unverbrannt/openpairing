import { describe, expect, it } from "vitest";
import { linkIdOf, linkOfRow, parseLinkId, shownBroadcastGame, shownGameByLink } from "../linked";
import { linkedPlayers, shownNames } from "../linked-players";
import { resultSuggestion, type SuggestionInput } from "../suggestion";

const anna = { name: "Anna Alt", fideId: "11" };
const bert = { name: "Bert Blau", fideId: "22" };
const pgn = (white: string, black: string) => `[White "${white}"]\n[Black "${black}"]\n\n1. e4 *`;

describe("the link of a game", () => {
  it("names the game of an encounter and reads it back", () => {
    expect(linkIdOf("p")).toBe("p");
    expect(parseLinkId(linkIdOf("p", 3))).toEqual({ id: "p", gameNo: 3 });
    expect(parseLinkId("p")).toEqual({ id: "p", gameNo: 1 });
    expect(linkOfRow({ pairingId: null, boardPairingId: null, gameNo: 1 })).toBeNull();
    expect(linkOfRow({ pairingId: null, boardPairingId: "b", gameNo: 1 })).toBe("b");
  });

  it("shows the game being played, else the last one", () => {
    const games = [{ id: 1, p: "x", status: "FINISHED" }, { id: 2, p: "x", status: "LIVE" }, { id: 3, p: "x", status: "FINISHED" }, { id: 4, p: "y", status: "FINISHED" }, { id: 5, p: "y", status: "FINISHED" }];
    expect(shownBroadcastGame(games.slice(0, 3))?.id).toBe(2);
    const shown = shownGameByLink(games, (g) => g.p);
    expect([shown.get("x")?.id, shown.get("y")?.id]).toEqual([2, 5]);
  });
});

describe("linkedPlayers", () => {
  const pairing = { whitePlayer: anna, blackPlayer: bert };
  it("seats the players as they played", () => {
    expect(linkedPlayers({ pgn: pgn("Alt, Anna", "Blau, Bert"), gameNo: 1, pairing })).toMatchObject({ white: anna, changedOver: false });
    expect(linkedPlayers({ pgn: pgn("Blau, Bert", "Alt, Anna"), gameNo: 2, pairing })).toMatchObject({ white: bert, changedOver: true });
  });
  it("follows the moves of a game linked with the colours reversed", () => {
    expect(linkedPlayers({ pgn: pgn("Blau, Bert", "Alt, Anna"), gameNo: 1, pairing })).toMatchObject({ white: bert, black: anna, changedOver: true });
  });
  it("falls back to the PGN's names", () => {
    expect(shownNames({ pgn: pgn("X", "Y"), pairing: null })).toEqual({ whiteName: "X", blackName: "Y" });
  });
});

describe("resultSuggestion", () => {
  const input = (more: Partial<SuggestionInput>): SuggestionInput => ({
    pgn: pgn("Alt, Anna", "Blau, Bert"), resultTag: "1-0", gameNo: 1, encounter: false, boardPairing: null,
    pairing: { id: "p", result: "NOT_PLAYED", encounterResults: null, whitePlayer: anna, blackPlayer: bert }, ...more,
  });
  it("offers the PGN's result, never for an unfinished game", () => {
    expect(resultSuggestion(input({})).entry).toEqual({ results: [{ pairingId: "p", result: "WHITE_WIN" }] });
    expect(resultSuggestion(input({ resultTag: null })).entry).toBeNull();
  });
  it("turns it round when the colours are reversed", () => {
    expect(resultSuggestion(input({ pgn: pgn("Blau, Bert", "Alt, Anna") }))).toMatchObject({ coloursReversed: true, entry: { results: [{ result: "BLACK_WIN" }] } });
  });
  it("writes game 2 of an encounter from the first player's side", () => {
    expect(resultSuggestion(input({ encounter: true, gameNo: 2, pgn: pgn("Blau, Bert", "Alt, Anna") }))).toMatchObject({ coloursReversed: false, entry: { results: [{ pairingId: "p", game: 2, result: "BLACK_WIN" }] } });
  });
  it("offers nothing once a result is entered, and says which", () => {
    const pairing = { ...input({}).pairing!, result: "DRAW" as const };
    expect(resultSuggestion(input({ pairing }))).toMatchObject({ official: "1/2-1/2", entry: null });
  });
});
