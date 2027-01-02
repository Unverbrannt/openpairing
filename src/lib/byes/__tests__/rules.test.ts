import { describe, expect, it } from "vitest";
import { byeLabel } from "../label";
import { byeRefusal, byeRulesOf, pointsByRound, type ByeRules } from "../rules";
import { byeChanges, playerByeRounds, registrationByes, type ByeBoardEntry, type ByeRoundInfo } from "../store";
import { byeRuleLines } from "../summary";

const rules: ByeRules = { rounds: [0.5, 0.5, 0.5, 0, 0, null], max: 2, maxScoring: 1, approval: false };
const now = new Date("2027-01-10T12:00:00Z");
const at = (o: Partial<Parameters<typeof byeRefusal>[2]> = {}) => ({ paired: false, deadline: null, now, others: 0, ...o });

describe("the rules in effect", () => {
  it("without own rules every round is open for the one set value", () => {
    expect(byeRulesOf({ rounds: 3, pointsForRequestedBye: 0.5 })).toEqual({ rounds: [0.5, 0.5, 0.5], max: null, maxScoring: null, approval: false });
  });
  it("follow the number of rounds", () => {
    expect(byeRulesOf({ rounds: 7, pointsForRequestedBye: 0, byeRules: JSON.stringify(rules) }).rounds).toEqual([0.5, 0.5, 0.5, 0, 0, null, 0]);
    expect(byeRulesOf({ rounds: 2, pointsForRequestedBye: 0, byeRules: JSON.stringify(rules) }).rounds).toEqual([0.5, 0.5]);
  });
  it("broken text is no rules", () => expect(byeRulesOf({ rounds: 1, pointsForRequestedBye: 1, byeRules: "{" }).rounds).toEqual([1]));
  it("rounds alike are one line", () => {
    expect(byeRuleLines(rules)).toEqual([{ rounds: "1–3", points: 0.5 }, { rounds: "4–5", points: 0 }, { rounds: "6", points: null }]);
  });
});

describe("what a bye is worth", () => {
  it("only the first ones score", () => {
    expect([...pointsByRound(rules, [{ round: 3, points: null }, { round: 1, points: null }])]).toEqual([[1, 0.5], [3, 0]]);
  });
  it("one that scores nothing does not use up the limit", () => {
    expect(pointsByRound({ ...rules, rounds: [0, 0.5] }, [{ round: 1, points: null }, { round: 2, points: null }]).get(2)).toBe(0.5);
  });
  it("the arbiter's value stands", () => expect(pointsByRound(rules, [{ round: 6, points: 1 }]).get(6)).toBe(1));
});

describe("may a player ask?", () => {
  it.each([
    ["an open round", 1, at(), null],
    ["a closed round", 6, at(), "notAllowed"],
    ["a round that does not exist", 9, at(), "notAllowed"],
    ["a paired round", 1, at({ paired: true }), "paired"],
    ["the deadline itself", 1, at({ deadline: now }), "deadline"],
    ["before it", 1, at({ deadline: new Date(now.getTime() + 1) }), null],
    ["one too many", 1, at({ others: 2 }), "max"],
  ] as const)("%s", (_n, round, when, answer) => expect(byeRefusal(rules, round, when)).toBe(answer));
});

describe("a player's rounds", () => {
  const info = (round: number, status: ByeRoundInfo["status"], deadline: string | null = null): ByeRoundInfo => ({ round, points: rules.rounds[round - 1], status, startsAt: null, deadline });
  const rounds = playerByeRounds(
    rules,
    [info(1, "COMPLETED"), info(2, "PENDING", "2027-01-10T11:00:00Z"), info(3, "FUTURE"), info(4, "FUTURE")],
    [{ round: 2, points: null, status: "APPROVED", byPlayer: true }, { round: 3, points: null, status: "APPROVED", byPlayer: true }, { round: 4, points: null, status: "REJECTED", byPlayer: true }],
    now,
  );
  it("own byes come off until the deadline", () => expect(rounds.map((r) => r.bye?.canCancel)).toEqual([undefined, false, true, false]));
  it("a declined one does not count towards the limits", () => expect(rounds.map((r) => r.bye?.points)).toEqual([undefined, 0.5, 0, 0]));
  it("says why a round is closed", () => expect(rounds.map((r) => r.refusal)).toEqual(["paired", "deadline", "max", "max"]));
  it("reads a registration's rounds", () => {
    expect(registrationByes({ byeRounds: [3, 1, 3, 0, "2"] })).toEqual([1, 3]);
    expect(registrationByes(null)).toEqual([]);
  });
});

describe("other rules", () => {
  const entry = (id: string, round: number, points: 0 | 0.5 | 1, more: Partial<ByeBoardEntry> = {}): ByeBoardEntry => ({ id, playerId: "p", name: "P", round, status: "APPROVED", byPlayer: true, points, deviates: false, fixed: null, roundId: `r${round}`, paired: false, ...more });
  it("name the byes they change, closed rounds keep theirs", () => {
    const board = [entry("a", 1, 0.5), entry("b", 2, 0), entry("c", 3, 0.5)];
    const changes = byeChanges({ rounds: [1, 0, null], max: null, maxScoring: null, approval: false }, board, new Map(board.map((e) => [e.id, e.fixed])), new Set([1]));
    expect(changes.map((c) => [c.id, c.from, c.to, c.closed, c.paired])).toEqual([["a", 0.5, 1, false, true], ["c", 0.5, 0.5, true, false]]);
  });
  it("leave the arbiter's value alone", () => {
    const board = [entry("a", 1, 1, { fixed: 1, deviates: true })];
    expect(byeChanges({ ...rules, rounds: [0] }, board, new Map([["a", 1]]), new Set())).toEqual([]);
  });
});

describe("the label", () => {
  const words = { requested: (p: string) => `Freilos (${p})`, allocated: "spielfrei" };
  it.each([
    [{ result: "HALF_POINT_BYE" }, "Freilos (½)"],
    [{ result: "ZERO_POINT_BYE", byeRequested: null }, "Freilos (0)"],
    [{ result: "BYE", byeRequested: true }, "Freilos (1)"],
    [{ result: "BYE" }, "spielfrei"],
    [{ result: "HALF_POINT_BYE", byeRequested: false }, "spielfrei (½)"],
    [{ result: "NOT_PLAYED" }, "spielfrei"],
  ])("%j", (row, text) => expect(byeLabel(row, words)).toBe(text));
});
