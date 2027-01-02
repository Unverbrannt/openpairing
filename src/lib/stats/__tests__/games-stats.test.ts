/** Statistics from moves, a tournament's statistics, achievements and the year (docs/statistics.md). */
import { describe, expect, it } from "vitest";
import { achievementsOf } from "../achievements";
import { readGameFacts } from "../facts";
import { playerMoveStats } from "../player-moves";
import { seriesName } from "../tournament-load";
import { tournamentMoveStats, type MovedGame } from "../tournament-moves";
import { roundInNumbers, tournamentResultStats, type RoundTable, type TournamentGame, type TournamentInput } from "../tournament-results";
import type { PlayerGame, Score } from "../types";
import { ratingChangeIn, yearReview, yearsOf } from "../year-review";

const facts = (moves: string, tags = "") => readGameFacts(`${tags}\n${moves}\n`)!;
const MATE = facts("1. e4 c6 2. d4 d5 3. Nc3 dxe4 4. Nxe4 Nd7 5. Qe2 Ngf6 6. Nd6# 1-0");
const SHORT = facts("1. e4 e5 2. Nf3 Nc6 3. Bb5 a6 4. Ba4 Nf6 5. O-O Be7 6. Re1 b5 7. Bb3 d6 1-0");
let n = 0;
const game = (score: Score, more: Partial<PlayerGame> = {}): PlayerGame => ({ id: `g${++n}`, tournament: { id: "A", name: "A", completed: true }, day: "2027-01-02", clock: null, round: 3, lastRound: false, tiebreak: false, board: 1, colour: "white", score, rating: 1500, format: "STANDARD", facts: null, increment: null, opponent: { key: "x", name: "Gegner", rating: 1500 }, ...more });
const times = (k: number, make: (i: number) => PlayerGame) => Array.from({ length: k }, (_, i) => make(i));
const P = (id: string, rating = 1500) => ({ id, name: id, rating });
const tg = (round: number, white: string, black: string, score: Score, wr = 1500, br = 1500): TournamentGame => ({ id: `t${++n}`, round, board: 1, tiebreak: false, white: P(white, wr), black: P(black, br), score });
const input = (games: TournamentGame[], more: Partial<TournamentInput> = {}): TournamentInput => ({ games, entrants: [], tables: [], rounds: 5, win: 1, year: 2027, editions: [], ...more });
const table = (round: number, ...names: string[]): RoundTable => ({ round, finished: true, rows: names.map((name, i) => ({ id: name, name, rank: i + 1, points: 5 - i })) });

describe("from the moves", () => {
  it("only games with moves count, and the statistic says so", () => {
    const list = [...times(5, () => game(1, { facts: SHORT })), ...times(3, () => game(0))];
    const white = playerMoveStats(list).find((s) => s.key === "openingsWhite")!;
    expect(white).toMatchObject({ from: "moves", based: 5 });
    expect(white.lines[0]).toMatchObject({ label: "Ruy Lopez", value: { wins: 5, draws: 0, losses: 0 } });
    expect(playerMoveStats(times(4, () => game(1, { facts: SHORT }))).some((s) => s.key === "openingsWhite")).toBe(false);
  });
  it("castling, mates and the player's own side", () => {
    const list = [...times(5, () => game(1, { facts: SHORT })), game(1, { facts: MATE }), game(0, { facts: MATE, colour: "black" })];
    const stats = playerMoveStats(list);
    const of = (key: string) => stats.find((s) => s.key === key)!;
    expect(of("mates").lines[0].value).toMatchObject({ kind: "part", value: 2 / 7, count: 2 });
    // Mate given, not suffered.
    expect(of("matePiece")).toMatchObject({ based: 1, lines: [{ label: { key: "knight" }, value: { value: 1 } }] });
    expect(of("rare").lines.map((l) => l.label)).toEqual([{ key: "smotheredMate" }]);
    expect(of("castling").lines.map((l) => l.label)).toEqual([{ key: "castledShort" }]);
  });
  it("no thinking times without clock times", () => {
    expect(playerMoveStats(times(6, () => game(1, { facts: SHORT }))).filter((s) => s.from === "clocks")).toEqual([]);
  });
});

describe("a tournament", () => {
  const games = [tg(1, "a", "b", 1, 1300, 1900), tg(1, "c", "d", 0.5), tg(2, "a", "c", 1, 1300, 1500), tg(2, "b", "d", 0, 1900, 1500), tg(3, "a", "d", 1, 1300, 1500), tg(3, "b", "c", 1, 1900, 1500)];
  const of = (i: TournamentInput, key: string) => tournamentResultStats(i).find((s) => s.key === key);

  it("surprises, by round and in all", () => {
    expect(of(input(games), "surprises")!.lines.slice(0, 2)).toMatchObject([{ label: { key: "wholeTournament" }, value: { text: { values: { white: "a", black: "b" } } } }, { label: { key: "round", values: { round: 1 } } }]);
  });
  it("unbeaten and every point", () => {
    expect(of(input(games), "unbeaten")!.lines).toMatchObject([{ label: { key: "perfect" }, value: { text: "a" } }, { label: { key: "unbeaten" }, value: { text: "a" } }]);
  });
  it("lead, jump and climber come from the tables", () => {
    const tables = [table(1, "a", "b", "c"), table(2, "b", "a", "c"), table(3, "b", "c", "a")];
    const entrants = ["a", "b", "c"].map((id, i) => ({ id, name: id, club: null, rating: 1500, startingRank: [1, 3, 2][i], birthYear: null }));
    expect(of(input(games, { tables, entrants }), "lead")!.lines).toMatchObject([{ value: { value: 1 } }, { value: { text: { values: { name: "b", count: 2 } } } }]);
    expect(of(input(games, { tables, entrants }), "climber")!.lines[1].value).toMatchObject({ text: { values: { from: 3, to: 1 } } });
    expect(of(input(games), "lead")).toBeUndefined();
  });
  it("who could still win before the last round", () => {
    const before = table(4, "a", "b", "c", "d"); // 5, 4, 3, 2 points
    const many = [1, 2, 3, 4].flatMap((r) => [tg(r, "a", "b", 1), tg(r, "c", "d", 1)]);
    expect(of(input(many, { tables: [before] }), "tension")!.lines[0].value).toMatchObject({ value: 2 });
  });
  it("ages only from five people in a group", () => {
    const people = (k: number, birthYear: number) => times(k, () => game(1)).map((g) => ({ id: g.id, name: g.id, club: null, rating: 0, startingRank: 1, birthYear }));
    expect(of(input(games, { entrants: [...people(5, 2016), ...people(4, 1990)] }), "ages")!.lines).toMatchObject([{ label: { key: "under13" } }]);
  });
  it("the round in numbers; nothing before its first result", () => {
    expect(roundInNumbers(input([]))).toBeNull();
    expect(roundInNumbers(input(games))).toMatchObject({ round: 3, based: 2, lines: [{ label: { key: "gamesPlayed" }, value: { value: 2 } }, { value: { wins: 2 } }, { label: { key: "biggestSurprise" } }] });
  });
  it("moves: openings and the fastest mate", () => {
    const moved: MovedGame[] = [...times(5, () => game(1)).map(() => ({ ...tg(1, "a", "b", 1), facts: SHORT, increment: null })), { ...tg(2, "c", "d", 1), facts: MATE, increment: null }];
    const stats = tournamentMoveStats(moved);
    expect(stats.find((s) => s.key === "popularOpenings")!.lines[0]).toMatchObject({ label: "Ruy Lopez", value: { wins: 5 } });
    expect(stats.find((s) => s.key === "fastestMate")!.lines[0].value).toMatchObject({ text: { values: { white: "c", moves: 6 } } });
  });
  it("editions: the same name but for year and number", () => {
    expect(seriesName("3. Stadtmeisterschaft 2026")).toBe(seriesName("4. Stadtmeisterschaft 2026/27"));
    expect(seriesName("Open A")).not.toBe(seriesName("Open B"));
  });
});

describe("achievements and the year", () => {
  it("five wins in a row, a giant, unbeaten: each with its game", () => {
    const list = [game(0.5), ...times(5, (i) => game(1, i === 2 ? { opponent: { key: "r", name: "R", rating: 1700 } } : {}))];
    expect(achievementsOf(list, "A").map((a) => [a.key, a.game])).toEqual([["firstTournamentWin", 5], ["giantSlayer", 3], ["fiveInARow", 5], ["unbeatenTournament", 5]]);
    // A corrected result takes them back.
    expect(achievementsOf(list.map((g, i) => (i === 4 ? { ...g, score: 0 as Score } : g)), null).map((a) => a.key)).toEqual(["giantSlayer"]);
    expect(achievementsOf([game(0)], null)).toEqual([]);
  });
  it("the year counts its own games", () => {
    const list = [game(0, { day: "2026-12-31" }), ...times(5, () => game(1, { facts: SHORT }))];
    expect(yearsOf(list)).toEqual([2027, 2026]);
    expect(yearReview(list, 2027)).toMatchObject({ games: 5, wins: 5, losses: 0, tournaments: 1, opening: { name: "Ruy Lopez", games: 5 }, opponent: { games: 5 } });
    expect(yearReview(list, 2025)).toBeNull();
  });
  it("the rating: from the last list before the year to the last one in it", () => {
    const at = (day: string, rating: number) => ({ observedAt: new Date(day), rating });
    expect(ratingChangeIn([at("2026-11-01", 1500), at("2027-03-01", 1520), at("2027-09-01", 1555)], 2027, "DWZ")).toEqual({ kind: "DWZ", from: 1500, to: 1555 });
    expect(ratingChangeIn([at("2027-03-01", 1520)], 2027, "DWZ")).toBeNull();
  });
});
