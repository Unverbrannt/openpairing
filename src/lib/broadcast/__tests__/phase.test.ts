import { describe, expect, it } from "vitest";
import { nextPollMs, pollSecondsOf } from "../backoff";
import { boardPhase, interruptedAfterMs, isLiveBoard, isPublicBoard, pairingGameOf, shownPhases, type PhaseFacts } from "../phase";

const SOURCE = { kind: "LIVECHESS", status: "ACTIVE", interruptedAt: null };
const board = (o: Partial<PhaseFacts> = {}): PhaseFacts => ({ status: "LIVE", moveCount: 3, boardState: null, source: SOURCE, ...o });

describe("boardPhase", () => {
  it.each([
    ["live", board()],
    ["unmatched", board({ status: "UNMATCHED" })],
    ["waiting", board({ moveCount: 0 })],
    ["off", board({ boardState: "OFF" })],
    ["interrupted", board({ boardState: "LOST" })],
    ["interrupted", board({ source: { ...SOURCE, interruptedAt: "2027-01-01" } })],
    ["interrupted", board({ source: { ...SOURCE, status: "PAUSED" } })],
    ["finished", board({ status: "FINISHED", boardState: "LOST" })],
    ["live", board({ moveCount: 0, source: { ...SOURCE, kind: "ONLINE" } })],
  ])("%s", (phase, facts) => expect(boardPhase(facts)).toBe(phase));

  it("shows the public the boards played on only: 3 of 10", () => {
    const boards = [board(), board(), board(), ...Array.from({ length: 7 }, (_, i) => board(i < 4 ? { moveCount: 0 } : i < 6 ? { status: "UNMATCHED" } : { boardState: "OFF" }))];
    expect(boards.filter(isPublicBoard)).toHaveLength(3);
    expect(boards.filter(isLiveBoard)).toHaveLength(3);
  });
  it("keeps the last position of a lost board, without calling it live", () => {
    expect(isPublicBoard(board({ boardState: "LOST" }))).toBe(true);
    expect(shownPhases([board({ boardState: "LOST" })])[0].status).toBe("FINISHED");
  });
  it("marks an encounter whose games were entered by the broadcast", () => {
    const game = (id: string, o: Partial<PhaseFacts>, autoEnteredAt: Date | null = null) => ({ id, autoEnteredAt, ...board(o) });
    expect(pairingGameOf([game("a", { status: "FINISHED" }, new Date()), game("b", {})])).toEqual({ id: "b", status: "LIVE", autoEntered: true });
    expect(pairingGameOf([game("a", { moveCount: 0 })])?.status).toBe("IDLE");
    expect(pairingGameOf([])).toBeNull();
  });
});

describe("the poll interval", () => {
  it("reads 0 as half a second", () => {
    expect(pollSecondsOf(0)).toBe(0.5);
    expect(pollSecondsOf(2.5)).toBe(2.5);
  });
  it("grows with the failures and never beyond a minute", () => {
    expect([0, 1, 2, 3].map((n) => nextPollMs(0.5, n))).toEqual([500, 2000, 4000, 8000]);
    expect(nextPollMs(10, 9)).toBe(60_000);
  });
  it("calls a source interrupted after 20 seconds at the earliest", () => {
    expect(interruptedAfterMs(0.5)).toBe(20_000);
    expect(interruptedAfterMs(30)).toBe(90_000);
  });
});
