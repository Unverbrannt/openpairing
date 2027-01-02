/** The standings on the projector, from the kiosk's snapshot: one list for every kind of table. Pure. */
import type { RatingSource } from "@/lib/rating-lists/used-rating";
import type { OpenRound } from "@/lib/standings/table-state";
import type { KioskStandingsRowIndividual, KioskStandingsRowTeam, KioskStandingsSnapshot, KioskTiebreakColumn } from "@/lib/kiosk/types";

/** More tiebreaks would make the font too small for the hall. */
export const MAX_TIEBREAKS = 3;

/** The points again: a tiebreak of the setup, but already a column of its own. */
const POINTS = new Set(["POINTS", "TEAM_MATCH_POINTS", "TEAM_GAME_POINTS"]);
const shown = <T extends { type: string }>(list: readonly T[], max: number): T[] => list.filter((t) => !POINTS.has(t.type)).slice(0, max);

export type StandingRow =
  | { kind: "group"; id: string; name: string }
  | { kind: "row"; id: string; rank: number; name: string; rating: number | null; ratingMark?: RatingSource; values: number[]; withdrawn: boolean; change?: number; zone?: "PROMOTION" | "RELEGATION" };

export interface ProjectorStandings {
  /** The round the table stands after; null = none finished yet. */
  round: number | null;
  /** The round under way, if the table counts one. */
  open?: OpenRound;
  /** What `values` are: the points (for teams match and board points), then the tiebreaks. */
  columns: ({ kind: "score" | "mp" | "gp" } | ({ kind: "tiebreak" } & KioskTiebreakColumn))[];
  rows: StandingRow[];
  /** What the rating column holds; for teams the average. */
  ratingHead?: RatingSource | null;
  average?: boolean;
}

const player = (r: KioskStandingsRowIndividual): StandingRow => ({
  kind: "row",
  id: r.playerId,
  rank: r.rank,
  name: r.name,
  rating: r.rating > 0 ? r.rating : null,
  ...(r.ratingMark ? { ratingMark: r.ratingMark } : {}),
  values: [r.score, ...shown(r.tiebreaks, MAX_TIEBREAKS).map((t) => t.value)],
  withdrawn: r.withdrawn,
  ...(r.change ? { change: r.change } : {}),
});

const team = (r: KioskStandingsRowTeam): StandingRow => ({
  kind: "row",
  id: r.teamId,
  rank: r.rank,
  name: r.name,
  rating: r.averageRating > 0 ? Math.round(r.averageRating) : null,
  values: [r.matchPoints, r.gamePoints, ...shown(r.tiebreaks, MAX_TIEBREAKS - 1).map((t) => t.value)],
  withdrawn: r.withdrawn === true,
  ...(r.change ? { change: r.change } : {}),
  ...(r.zone ? { zone: r.zone } : {}),
});

const tiebreaks = (columns: readonly KioskTiebreakColumn[], max: number) => shown(columns, max).map((c) => ({ kind: "tiebreak" as const, ...c }));
const playerColumns = (c: readonly KioskTiebreakColumn[]): ProjectorStandings["columns"] => [{ kind: "score" }, ...tiebreaks(c, MAX_TIEBREAKS)];
const teamColumns = (c: readonly KioskTiebreakColumn[]): ProjectorStandings["columns"] => [{ kind: "mp" }, { kind: "gp" }, ...tiebreaks(c, MAX_TIEBREAKS - 1)];

/** `groupName`: a WAM group's label in words ("Group 3"). */
export function projectorStandings(s: KioskStandingsSnapshot, groupName: (label: string) => string): ProjectorStandings {
  const teams = s.variant === "team" || (s.variant === "grouped" && s.kind === "team");
  const table: ProjectorStandings = { ...tableOf(s, groupName), ratingHead: s.ratingHead ?? null, ...(teams ? { average: true } : {}) };
  return s.open && table.columns.length > 0 ? { ...table, open: s.open } : table;
}

function tableOf(s: KioskStandingsSnapshot, groupName: (label: string) => string): ProjectorStandings {
  // A tournament of several stages that is over: the places after all of them.
  if (s.finalRanking && s.finalRanking.length > 0) {
    return { round: null, columns: [], rows: s.finalRanking.map((r) => ({ kind: "row", id: r.entrantId, rank: r.rank, name: r.name, rating: null, values: [], withdrawn: false })) };
  }
  if (s.variant === "individual") return { round: s.round, columns: playerColumns(s.tiebreakColumns), rows: s.rows.map(player) };
  if (s.variant === "team") return { round: s.round, columns: teamColumns(s.tiebreakColumns), rows: s.rows.map(team) };
  if (s.variant === "wam") {
    // Each group counts its own rounds: one number only where they agree.
    const rounds = new Set(s.groups.map((g) => g.completedRounds));
    return {
      round: rounds.size === 1 ? [...rounds][0] || null : null,
      columns: playerColumns(s.groups[0]?.tiebreakColumns ?? []),
      rows: s.groups.flatMap((g): StandingRow[] => [{ kind: "group", id: `group:${g.groupName}`, name: groupName(g.groupName) }, ...g.rows.map(player)]),
    };
  }
  const heading = (g: { groupId: string; label: string }): StandingRow => ({ kind: "group", id: `group:${g.groupId}`, name: g.label });
  return s.kind === "team"
    ? { round: s.round, columns: teamColumns(s.groups[0]?.tiebreakColumns ?? []), rows: s.groups.flatMap((g) => [heading(g), ...g.rows.map(team)]) }
    : { round: s.round, columns: playerColumns(s.groups[0]?.tiebreakColumns ?? []), rows: s.groups.flatMap((g) => [heading(g), ...g.rows.map(player)]) };
}
