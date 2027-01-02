import { describe, expect, it } from "vitest";
import { performance, playerResultStats } from "../player-results";
import type { PlayerGame, Score } from "../types";

let n = 0;
const game = (score: Score, more: Partial<Omit<PlayerGame, "tournament" | "opponent">> & { in?: string; vs?: string; elo?: number } = {}): PlayerGame => {
  const { in: where = "A", vs = "Gegner", elo = 1500, ...rest } = more;
  return { id: `g${++n}`, tournament: { id: where, name: where, completed: true }, day: "2027-01-02", clock: null, round: 3, lastRound: false, tiebreak: false, board: 1, colour: "white", score, rating: 1500, format: "STANDARD", facts: null, increment: null, ...rest, opponent: { key: vs, name: vs, rating: elo } };
};
const stat = (games: PlayerGame[], key: string) => playerResultStats(games).find((s) => s.key === key);
const value = (games: PlayerGame[], key: string, line = 0) => stat(games, key)?.lines[line].value;

describe("player statistics from results", () => {
  it("says nothing on two games", () => {
    expect(playerResultStats([game(1, { vs: "x" }), game(0, { vs: "y" })])).toEqual([]);
  });

  it("nemesis and favourite: from three games, by the balance", () => {
    const games = [game(0, { vs: "X" }), game(0, { vs: "X" }), game(0.5, { vs: "X" }), game(1, { vs: "Y" }), game(1, { vs: "Y" }), game(0, { vs: "Y" }), game(0, { vs: "Z" }), game(0, { vs: "Z" })];
    expect(stat(games, "nemesis")!.lines[0]).toMatchObject({ label: "X", value: { wins: 0, draws: 1, losses: 2 } });
    expect(stat(games, "favourite")!.lines[0]).toMatchObject({ label: "Y", value: { wins: 2, losses: 1 } });
    // Three level games are neither.
    expect(stat([0.5, 0.5, 0.5].map((s) => game(s as Score)), "nemesis")).toBeUndefined();
  });

  it("giants: 200 points and more, wins only", () => {
    expect(value([game(1, { elo: 1700, vs: "R" }), game(1, { elo: 1699 }), game(0, { elo: 2000 })], "giants")).toMatchObject({ value: 1 });
    expect(stat([game(1, { elo: 1700, rating: 0 })], "giants")).toBeUndefined();
  });

  it("longest runs", () => {
    const games = ([1, 1, 0.5, 1, 1, 1, 0, 1] as Score[]).map((s) => game(s));
    expect(stat(games, "streaks")!.lines.map((l) => (l.value as { value: number }).value)).toEqual([3, 6, 5]);
    expect(stat(games, "streaks")!.lines[0].games).toEqual([3, 4, 5]);
  });

  it("a comeback is the next game of the same tournament", () => {
    const pairs = ["A", "B", "C", "D", "E"].flatMap((t) => [game(0, { in: t, round: 1 }), game(1, { in: t, round: 2 })]);
    expect(value(pairs, "comeback")).toEqual({ kind: "share", value: 1, of: 5 });
  });

  it("settled: one win for each loss paid back", () => {
    const games = [game(1, { vs: "X" }), game(0, { vs: "X" }), game(1, { vs: "X" }), game(1, { vs: "X" }), game(1, { vs: "Y" })];
    expect(stat(games, "settled")).toMatchObject({ based: 1, games: [2] });
  });

  it("performance and the best tournament against one's own rating", () => {
    expect(performance([game(1), game(0)])).toBe(1500);
    const games = [...[1, 1, 1, 1, 0].map((s) => game(s as Score, { in: "Good" })), ...[0, 0, 0, 1, 0].map((s) => game(s as Score, { in: "Bad" }))];
    expect(stat(games, "bestTournament")!.lines.map((l) => l.value)).toMatchObject([{ text: "Good" }, { value: 1740 }, { value: 240 }]);
  });

  it("double rounds need a schedule and ten games", () => {
    const day = (i: number) => `2027-01-0${i}`;
    const games = [1, 2, 3, 4, 5].flatMap((i) => [game(1, { day: day(i), clock: 600, round: 2 * i - 1 }), game(0, { day: day(i), clock: 900, round: 2 * i })]);
    expect(stat(games, "doubleRounds")!.lines.map((l) => l.value)).toMatchObject([{ value: 1, of: 5 }, { value: 0, of: 5 }]);
    expect(stat(games.map((g) => ({ ...g, clock: null })), "doubleRounds")).toBeUndefined();
  });

  it("day times and strength show only groups with five games", () => {
    const games = [...Array.from({ length: 5 }, () => game(1, { clock: 600, elo: 1600 })), game(0, { clock: 1200, elo: 1400 })];
    expect(stat(games, "dayTime")!.lines).toHaveLength(1);
    expect(stat(games, "strength")!.lines.map((l) => l.label)).toEqual([{ key: "stronger" }]);
  });
});
