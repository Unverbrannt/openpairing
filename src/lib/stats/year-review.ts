/** A player's year: what the review page and its picture show. Pure. */
import { openingFamily } from "./openings";
import { performance } from "./player-results";
import { bestBy, groupBy } from "./tools";
import { MIN_GAMES, type PlayerGame } from "./types";

export interface RatingChange {
  kind: "DWZ" | "FIDE";
  from: number;
  to: number;
}
export interface YearReview {
  year: number;
  games: number;
  wins: number;
  draws: number;
  losses: number;
  tournaments: number;
  /** The tournament with the best performance; from five rated games on. */
  best: { tournament: string; performance: number } | null;
  /** Among the games with moves. */
  opening: { name: string; games: number } | null;
  /** Met at least twice. */
  opponent: { name: string; games: number } | null;
  rating: RatingChange | null;
}

export const yearsOf = (games: readonly PlayerGame[]): number[] => [...new Set(games.flatMap((g) => (g.day ? [Number(g.day.slice(0, 4))] : [])))].sort((a, b) => b - a);

export function yearReview(games: readonly PlayerGame[], year: number, rating: RatingChange | null = null): YearReview | null {
  const own = games.filter((g) => g.day?.startsWith(`${year}-`));
  if (own.length === 0) return null;
  const rated = [...groupBy(own.filter((g) => g.opponent.rating > 0), (g) => g.tournament.id).values()].filter((l) => l.length >= MIN_GAMES);
  const best = bestBy(rated, performance);
  const most = <K>(groups: Map<K, PlayerGame[]>) => bestBy([...groups.values()], (l) => l.length);
  const opening = most(groupBy(own, (g) => (g.facts?.opening ? openingFamily(g.facts.opening) : null)));
  const opponent = most(groupBy(own, (g) => g.opponent.key));
  const count = (score: number) => own.filter((g) => g.score === score).length;
  return {
    year, games: own.length, wins: count(1), draws: count(0.5), losses: count(0),
    tournaments: new Set(own.map((g) => g.tournament.id)).size,
    best: best && { tournament: best[0].tournament.name, performance: performance(best) },
    opening: opening && opening.length >= 2 ? { name: openingFamily(opening[0].facts!.opening!), games: opening.length } : null,
    opponent: opponent && opponent.length >= 2 ? { name: opponent.at(-1)!.opponent.name, games: opponent.length } : null,
    rating,
  };
}

/** From the last list before the year (else its first one) to the last one in it. */
export function ratingChangeIn(series: readonly { observedAt: Date; rating: number }[], year: number, kind: RatingChange["kind"]): RatingChange | null {
  const sorted = [...series].sort((a, b) => a.observedAt.getTime() - b.observedAt.getTime());
  const inYear = sorted.filter((p) => p.observedAt.getUTCFullYear() === year);
  const from = sorted.findLast((p) => p.observedAt.getUTCFullYear() < year) ?? inYear[0];
  const to = inYear.at(-1);
  return from && to && from !== to ? { kind, from: from.rating, to: to.rating } : null;
}
