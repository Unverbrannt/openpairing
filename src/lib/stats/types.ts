/**
 * The statistics of players and tournaments (docs/plans/profile-broadcast-statistics.md, step 6).
 * Pure functions turn games into `Stat`s; every surface shows a `Stat` the
 * same way. Only games played over the board (or online) come in: no byes,
 * no forfeits. A definition that needs more games than there are gives null.
 */
import type { TimeControlType } from "@/generated/prisma/client";
import type { GameFacts } from "./facts";

/** Games a statistic needs unless its definition says otherwise. */
export const MIN_GAMES = 5;

export type Score = 0 | 0.5 | 1;
export interface Opponent {
  /** The same person in every tournament. */
  key: string;
  name: string;
  /** In that tournament; 0 = none. */
  rating: number;
}

/** A played game, seen from the player. Lists are in playing order. */
export interface PlayerGame {
  id: string;
  tournament: { id: string; name: string; completed: boolean };
  /** The day, `2027-01-02`; null = the tournament has no date. */
  day: string | null;
  /** The round's start as local clock time, minutes after midnight; null = no schedule. */
  clock: number | null;
  round: number;
  /** The last round of the tournament. */
  lastRound: boolean;
  /** A tiebreak game of a knockout. */
  tiebreak: boolean;
  board: number;
  colour: "white" | "black";
  score: Score;
  opponent: Opponent;
  rating: number;
  format: TimeControlType;
  facts: GameFacts | null;
  /** Seconds added per move; null = not known. */
  increment: number | null;
}

/** A word of the interface (`stats.line.<key>`), or a name as it is. */
export type Text = string | { key: string; values?: Record<string, string | number> };
export type Value =
  /** The share of the points in `of` games. */
  | { kind: "share"; value: number; of: number }
  /** `count` of all: their share. */
  | { kind: "part"; value: number; count: number }
  | { kind: "score"; wins: number; draws: number; losses: number }
  | { kind: "number"; value: number; digits?: number; signed?: boolean }
  | { kind: "text"; text: Text };

export interface Line {
  label?: Text;
  value: Value;
  /** Positions in the list of games: what a click shows. Absent: those of the whole statistic. */
  games?: number[];
}
export type Source = "results" | "moves" | "clocks";
export interface Stat {
  key: string;
  area: string;
  /** What was evaluated: every game, those with moves, those with clock times. */
  from: Source;
  /** How many games it rests on. */
  based: number;
  lines: Line[];
  games: number[];
  /** A board of 64 numbers, a1 first. */
  squares?: number[];
  /** Lines of a chart: one per name, a value (or null) per step. */
  series?: { name: string; values: (number | null)[] }[];
}
