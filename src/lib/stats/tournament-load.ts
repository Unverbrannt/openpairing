/**
 * A tournament's statistics, read from its games as the reader may see them
 * and kept in memory until something it shows changes (`liveVersion`): many
 * open pages cost one calculation.
 */
import { LIVE_VIEW, type BroadcastView } from "@/lib/broadcast/view";
import { db } from "@/lib/db";
import { roundScoringOf } from "@/lib/follow-up/round-points";
import { ENCOUNTER_SELECT } from "@/lib/encounter/config";
import { loadIsLeagueDivision } from "@/lib/league/played-matches-load";
import { LISTED_TOURNAMENT_WHERE } from "@/lib/main-tournament/where";
import { effectiveRating } from "@/lib/pairing/rating-snapshot";
import { liveVersion } from "@/lib/standings/live-version";
import { loadScoreStandings } from "@/lib/standings/score-standings";
import { loadTableState } from "@/lib/standings/table-state";
import { resolveSingleStageGroups } from "@/lib/stages/public-surface";
import { loadGroupLetters } from "@/lib/swiss-groups/round";
import { getStandingsCategory, isTeamTournament } from "@/lib/tournament-types";
import { loadPlayedGames } from "./load-games";
import { loadMoves } from "./load-moves";
import { incrementIn, type ListedGame } from "./player-load";
import { roundInNumbers, tournamentResultStats, type Edition, type Entrant, type RoundTable, type TournamentInput } from "./tournament-results";
import { tournamentMoveStats, type MovedGame } from "./tournament-moves";
import type { Stat } from "./types";

export interface TournamentStats {
  total: number;
  stats: Stat[];
  /** "The round in numbers", the newest round first. */
  rounds: NonNullable<ReturnType<typeof roundInNumbers>>[];
  games: ListedGame[];
}

const SELECT = {
  id: true, name: true, type: true, rrMode: true, rounds: true, dateFrom: true, createdById: true, sortingDisplay: true, eventId: true, remoteLeagueSeason: true, pairingsAccordingTo: true, roundPhases: true, ...ENCOUNTER_SELECT,
} as const;
const load = (id: string) => db.tournament.findUniqueOrThrow({ where: { id }, select: SELECT });
type Row = Awaited<ReturnType<typeof load>>;

/** The table after every round; none where there is not one table for all. */
async function loadTables(t: Row, view: BroadcastView, publicView: boolean): Promise<RoundTable[]> {
  const category = getStandingsCategory(t.type);
  if (category !== "individual" && category !== "team") return [];
  const team = category === "team";
  if ((await db.stage.count({ where: { tournamentId: t.id } })) > 1) return [];
  if (await resolveSingleStageGroups(t.id, t.type, team ? "team" : "individual")) return [];
  if (await loadGroupLetters(t)) return [];
  const state = await loadTableState(t.id, undefined, { type: t.type, rrMode: t.rrMode, view, publicView, league: await loadIsLeagueDivision(t) });
  const tables: RoundTable[] = [];
  for (const { roundNumber } of state.rounds) {
    const at = state.at(roundNumber)!;
    const scope = at.live ? { live: at.live } : undefined;
    const rows = team
      ? (await loadScoreStandings(t.id, true, roundNumber, scope, { publicView })).rows.map((r) => ({ id: r.teamId, name: r.name, rank: r.rank, points: r.matchPoints }))
      : (await loadScoreStandings(t.id, false, roundNumber, scope)).rows.map((r) => ({ id: r.playerId, name: r.name, rank: r.rank, points: r.score }));
    if (rows.length > 0) tables.push({ round: roundNumber, finished: at.open === null, rows });
  }
  return tables;
}

/** "3. Stadtmeisterschaft 2026" and "4. Stadtmeisterschaft 2027" are one series. */
export const seriesName = (name: string): string => name.toLowerCase().replace(/\b(19|20)\d\d(\s*[/–-]\s*\d{2,4})?\b/g, " ").replace(/(^|\s)\d+\.(?=\s)/g, " ").replace(/\s+/g, " ").trim();

const average = (values: readonly number[]) => (values.length ? Math.round(values.reduce((s, v) => s + v, 0) / values.length) : null);

/** Earlier editions: the same organiser's finished, public tournaments of the same name but for year and number. */
async function loadEditions(t: Row): Promise<Edition[]> {
  const series = seriesName(t.name);
  if (!t.dateFrom || !t.createdById || series.length < 4) return [];
  const before = await db.tournament.findMany({ where: { ...LISTED_TOURNAMENT_WHERE, createdById: t.createdById, status: "COMPLETED", dateFrom: { lt: t.dateFrom } }, orderBy: { dateFrom: "desc" }, select: { id: true, name: true, dateFrom: true } });
  const same = before.filter((b) => seriesName(b.name) === series).slice(0, 5);
  return Promise.all(same.map(async (b) => {
    const players = await db.player.findMany({ where: { tournamentId: b.id }, select: { ratingNational: true, ratingInternational: true, ratingNationalAtStart: true, ratingInternationalAtStart: true } });
    return { name: b.name, year: b.dateFrom!.getUTCFullYear(), players: players.length, rating: average(players.map((p) => effectiveRating(p, t.sortingDisplay)).filter((r) => r > 0)) };
  }));
}

async function read(tournamentId: string, view: BroadcastView, publicView: boolean): Promise<TournamentStats> {
  const t = await load(tournamentId);
  const league = await loadIsLeagueDivision(t);
  const [played, tables, editions, players] = await Promise.all([
    loadPlayedGames({ tournamentId }, () => view),
    loadTables(t, view, publicView),
    loadEditions(t),
    db.player.findMany({ where: { tournamentId }, select: { id: true, name: true, club: true, startingRank: true, birthDate: true, ratingNational: true, ratingInternational: true, ratingNationalAtStart: true, ratingInternationalAtStart: true } }),
  ]);
  const moves = await loadMoves(played, () => view);
  // A league names only who has played at a board.
  const shown = league ? new Set(played.flatMap((g) => [g.white.id, g.black.id])) : null;
  const entrants: Entrant[] = players.filter((p) => !shown || shown.has(p.id)).map((p) => ({ id: p.id, name: p.name, club: p.club?.trim() || null, rating: effectiveRating(p, t.sortingDisplay), startingRank: p.startingRank, birthYear: p.birthDate?.getUTCFullYear() ?? null }));
  const games: MovedGame[] = played.map((g) => {
    const m = moves.get(g.id);
    const turned = m?.turned ?? false;
    return { id: g.id, round: g.round, board: g.board, tiebreak: g.tiebreak, white: turned ? g.black : g.white, black: turned ? g.white : g.black, score: turned ? ((1 - g.score) as 0 | 0.5 | 1) : g.score, facts: m?.facts ?? null, increment: incrementIn(g.ownTournament) };
  });
  const input: TournamentInput = {
    games, entrants, tables, rounds: t.rounds, editions,
    win: isTeamTournament(t.type) ? null : roundScoringOf(t).most({ roundNumber: t.rounds }),
    year: t.dateFrom?.getUTCFullYear() ?? null,
  };
  return {
    total: games.length,
    stats: [...tournamentResultStats(input), ...tournamentMoveStats(games)],
    rounds: [...new Set(games.map((g) => g.round))].sort((a, b) => b - a).map((round) => roundInNumbers(input, round)!),
    games: games.map((g, i) => ({ tournament: t.name, tournamentId: t.id, round: g.round, day: played[i].day, white: g.white.name, black: g.black.name, result: g.score === 1 ? "1-0" : g.score === 0 ? "0-1" : "½-½", replay: null })),
  };
}

const held = globalThis as typeof globalThis & { __tournamentStats?: Map<string, { version: string; stats: Promise<TournamentStats> }> };
const store = (held.__tournamentStats ??= new Map());
const MOST_KEPT = 30;

export async function loadTournamentStats(tournamentId: string, view: BroadcastView = LIVE_VIEW, publicView = false): Promise<TournamentStats> {
  const key = `${tournamentId}|${view.cutoff === null ? "now" : "delayed"}|${publicView}`;
  const facts = await db.broadcastGame.aggregate({ where: { round: { tournamentId }, status: "FINISHED", ...(view.cutoff ? { stateAt: { lte: view.cutoff } } : {}) }, _count: true, _max: { stateAt: true } });
  const sheets = await db.scoreSheet.aggregate({ where: { tournamentId, publishedAt: view.cutoff ? { lte: view.cutoff } : { not: null } }, _count: true, _max: { publishedAt: true } });
  const version = [await liveVersion(tournamentId, view), facts._count, facts._max.stateAt?.getTime(), sheets._count, sheets._max.publishedAt?.getTime()].join("|");
  const kept = store.get(key);
  if (kept?.version === version) return kept.stats;
  const entry = { version, stats: read(tournamentId, view, publicView) };
  store.delete(key);
  store.set(key, entry);
  entry.stats.catch(() => store.get(key) === entry && store.delete(key));
  for (const old of [...store.keys()].slice(0, Math.max(0, store.size - MOST_KEPT))) store.delete(old);
  return entry.stats;
}
