/** Several games of the same two players, and foreign games at a linked board: no stored move may be lost. */
import { describe, expect, it } from "vitest";
import { planGameWrites, type ExistingGameRow } from "../ingest";
import { matchGames } from "../match";
import { parseMultiGamePgn } from "../parse";
import type { CandidatePairing } from "../types";

const pgn = (round: string, white: string, black: string, moves: string) => `[Round "${round}"]\n[Board "1"]\n[White "${white}"]\n[Black "${black}"]\n\n${moves}\n`;
const A = "Alt, Anna";
const B = "Blau, Bert";
const game = (no: number): CandidatePairing => ({ id: no === 1 ? "p" : `p#${no}`, boardNumber: 1, whiteName: no % 2 ? A : B, blackName: no % 2 ? B : A, matchKey: "a|b", gameNo: no });

function stored(text: string, gameNo = 1): ExistingGameRow {
  const g = parseMultiGamePgn(text)[0];
  return {
    id: `row${gameNo}`, roundId: "r", status: "LIVE", pgn: g.pgn, currentFen: g.currentFen, moveCount: g.moveCount, whiteClockSec: null, blackClockSec: null,
    resultTag: g.resultTag, venueBoard: 1, lastError: null, pairingId: "p", boardPairingId: null, gameNo,
  } as ExistingGameRow;
}
const plan = (text: string, existing: ExistingGameRow[], candidates = [game(1), game(2)]) => planGameWrites("r", matchGames(parseMultiGamePgn(text), candidates), existing, "pairing");

describe("the next game of an encounter", () => {
  it("becomes a row of its own", () => {
    const first = stored(pgn("3.1", A, B, "1. e4 e5 2. Nf3 Nc6 1-0"));
    const result = plan(pgn("3.2", B, A, "1. d4 d5 2. c4 e6 3. Nc3 *"), [first]);
    expect(result.updates).toEqual([]);
    expect(result.creates[0].data).toMatchObject({ pairingId: "p", gameNo: 2, moveCount: 5 });
  });

  it("is told apart without a game number, by its colours", () => {
    const first = stored(pgn("3", A, B, "1. e4 e5 2. Nf3 Nc6 1-0"));
    const result = plan(pgn("3", B, A, "1. d4 d5 2. c4 *"), [first]);
    expect(result.updates).toEqual([]);
    expect(result.creates[0].data).toMatchObject({ pairingId: "p", gameNo: 2 });
  });
});

describe("a foreign game at a linked board", () => {
  it("never overwrites the moves there", () => {
    const first = stored(pgn("3", A, B, "1. e4 e5 *"));
    const result = plan(pgn("3", "Carl, C", "Dora, D", "1. d4 d5 2. c4 e6 *"), [first], [{ ...game(1), matchKey: undefined, gameNo: undefined }]);
    expect(result.updates).toEqual([]);
    expect(result.creates[0].data).toMatchObject({ pairingId: null, status: "UNMATCHED" });
  });
});
