/** A profile's statistics: its games, what they tell, and the list behind a click. */
import { outlineOfGermany, tournamentPoint } from "@/lib/geo/postal-codes";
import { findPlayersForProfileKey } from "@/lib/profile/aggregate";
import { loadFinalPlace } from "@/lib/profile/places";
import { loadRatingHistory } from "@/lib/profile/rating-history";
import { pgnTimeControl } from "@/lib/export/pgn-time-control";
import type { ProfileView } from "@/lib/profile/audience";
import { loadPlayedGames, type PlayedGame } from "./load-games";
import { achievementsOf, type Achievement } from "./achievements";
import { incrementOf } from "./facts";
import { loadMoves, type GameMoves } from "./load-moves";
import { playerMoveStats } from "./player-moves";
import { PRIVATE_STATS, playerResultStats } from "./player-results";
import type { PlayerGame, Score, Stat } from "./types";
import { ratingChangeIn, yearReview, yearsOf, type YearReview } from "./year-review";

/** A game in the list behind a statistic. */
export interface ListedGame {
  tournament: string;
  tournamentId: string;
  round: number;
  day: string | null;
  white: string;
  black: string;
  result: string;
  /** The game on the profile, where its moves are known and shown. */
  replay: string | null;
}
export interface TournamentPlace {
  name: string;
  tournaments: number;
  lat: number | null;
  lng: number | null;
}
export interface PlayerStats {
  /** Games over the board or online. */
  total: number;
  stats: Stat[];
  places: TournamentPlace[];
  /** Germany in dots, where a place is on it. */
  outline: [number, number][];
  /** Empty where the player hides them. */
  achievements: Achievement[];
  games: ListedGame[];
}

const resultOf = (score: Score): string => (score === 1 ? "1-0" : score === 0 ? "0-1" : "½-½");

/** Seconds added per move by the tournament's own time control; null where parts of it have another. */
export function incrementIn(t: PlayedGame["ownTournament"]): number | null {
  return t.matchSections || t.encounterSections || t.roundPhases ? null : incrementOf(pgnTimeControl(t.timeControl));
}

export function seenFrom(g: PlayedGame, own: ReadonlySet<string>, moves?: GameMoves): PlayerGame {
  const white = own.has(g.white.id);
  const [me, other] = white ? [g.white, g.black] : [g.black, g.white];
  return {
    id: g.id, tournament: g.tournament, day: g.day, clock: g.clock, round: g.round, lastRound: g.lastRound, tiebreak: g.tiebreak, board: g.board, format: g.format,
    // As the moves say it, where they are the other way round.
    colour: white !== (moves?.turned ?? false) ? "white" : "black",
    score: white ? g.score : ((1 - g.score) as Score),
    rating: me.rating,
    opponent: { key: other.key, name: other.name, rating: other.rating },
    facts: moves?.facts ?? null,
    increment: incrementIn(g.ownTournament),
  };
}

/** Every place once, with its number of tournaments; the most visited first. */
function placesOf(games: readonly PlayedGame[]): TournamentPlace[] {
  const places = new Map<string, TournamentPlace & { ids: Set<string> }>();
  for (const { ownTournament: t, tournament } of games) {
    const name = t.location?.split(/[,\n]/)[0].trim();
    if (!name) continue;
    const place = places.get(name.toLowerCase()) ?? { name, tournaments: 0, ids: new Set<string>(), ...(({ lat, lng }) => ({ lat, lng }))(tournamentPoint(t) ?? { lat: null, lng: null }) };
    place.ids.add(tournament.id);
    places.set(name.toLowerCase(), place);
  }
  return [...places.values()].map(({ ids, ...p }) => ({ ...p, tournaments: ids.size })).sort((a, b) => b.tournaments - a.tournaments || a.name.localeCompare(b.name));
}

/** The first tournament the player won; only one with at least half of the points can be it. */
async function firstTournamentWon(games: readonly PlayerGame[], played: readonly PlayedGame[], own: ReadonlySet<string>): Promise<string | null> {
  const ids = [...new Set(games.filter((g) => g.tournament.completed).map((g) => g.tournament.id))];
  for (const id of ids) {
    const mine = games.filter((g) => g.tournament.id === id);
    if (mine.reduce((n, g) => n + g.score, 0) * 2 < mine.length) continue;
    const row = played.find((g) => g.tournament.id === id)!;
    const place = await loadFinalPlace(row.ownTournament.id, own.has(row.white.id) ? row.white.id : row.black.id);
    if (place?.place === 1 && place.group === null && !place.team && place.total > 2) return id;
  }
  return null;
}

/** The player's games with what their moves say. */
async function loadOwnGames(profileKey: string) {
  const own = new Set((await findPlayersForProfileKey(profileKey, { publicView: true })).map((p) => p.id));
  if (own.size === 0) return { own, played: [], moves: new Map<string, GameMoves>(), games: [] };
  const played = await loadPlayedGames({ playerIds: [...own] });
  const moves = await loadMoves(played);
  return { own, played, moves, games: played.map((g) => seenFrom(g, own, moves.get(g.id))) };
}

/** A year of the player: the asked one, else the newest; `years`: those with games. */
export async function loadYearReview(profileKey: string, view: ProfileView, ids: { pkz: string | null; fideId: string | null }, asked?: number): Promise<{ years: number[]; review: YearReview | null } | null> {
  if (!view.stats || !view.settings.yearReviewShown) return null;
  const { games } = await loadOwnGames(profileKey);
  const years = yearsOf(games);
  const year = asked !== undefined && years.includes(asked) ? asked : years[0];
  if (year === undefined) return { years, review: null };
  const history = await loadRatingHistory(ids);
  return { years, review: yearReview(games, year, ratingChangeIn(history.DWZ, year, "DWZ") ?? ratingChangeIn(history.FIDE_STANDARD, year, "FIDE")) };
}

/** Null: this visitor may not see them. */
export async function loadPlayerStats(profileKey: string, view: ProfileView): Promise<PlayerStats | null> {
  if (!view.stats) return null;
  const { own, played, moves, games } = await loadOwnGames(profileKey);
  if (played.length === 0) return { total: 0, stats: [], places: [], outline: [], achievements: [], games: [] };
  const places = placesOf(played);
  const stats = [...playerResultStats(games), ...playerMoveStats(games)].filter((s) => view.nemesis || !PRIVATE_STATS.includes(s.key));
  return {
    total: played.length,
    stats,
    places,
    outline: places.some((p) => p.lat !== null) ? outlineOfGermany() : [],
    achievements: view.settings.badgesShown ? achievementsOf(games, await firstTournamentWon(games, played, own)) : [],
    games: played.map((g) => ({ tournament: g.tournament.name, tournamentId: g.tournament.id, round: g.round, day: g.day, white: g.white.name, black: g.black.name, result: resultOf(g.score), replay: view.games ? (moves.get(g.id)?.id ?? null) : null })),
  };
}

export interface HeadToHead {
  /** From the first player's side. */
  wins: number;
  draws: number;
  losses: number;
  /** Tournaments both played in, met or not. */
  tournaments: { id: string; name: string }[];
  games: ListedGame[];
}

/** Two players compared game by game; null where one of them keeps their games to themselves. */
export async function loadHeadToHead(a: { key: string; view: ProfileView }, b: { key: string; view: ProfileView }): Promise<HeadToHead | null> {
  if (!a.view.stats || !b.view.stats || a.key === b.key) return null;
  const [rowsA, rowsB] = await Promise.all([a, b].map((p) => findPlayersForProfileKey(p.key, { publicView: true })));
  const own = new Set(rowsA.map((p) => p.id));
  const other = new Set(rowsB.map((p) => p.id));
  const played = (await loadPlayedGames({ playerIds: [...own] })).filter((g) => other.has(g.white.id) || other.has(g.black.id));
  const mine = played.map((g) => seenFrom(g, own));
  const common = new Map(rowsA.filter((p) => rowsB.some((q) => q.tournamentId === p.tournamentId)).map((p) => [p.tournamentId, p.tournament.name]));
  return {
    wins: mine.filter((g) => g.score === 1).length,
    draws: mine.filter((g) => g.score === 0.5).length,
    losses: mine.filter((g) => g.score === 0).length,
    tournaments: [...common].map(([id, name]) => ({ id, name })),
    games: played.map((g) => ({ tournament: g.tournament.name, tournamentId: g.tournament.id, round: g.round, day: g.day, white: g.white.name, black: g.black.name, result: resultOf(g.score), replay: null })).reverse(),
  };
}
