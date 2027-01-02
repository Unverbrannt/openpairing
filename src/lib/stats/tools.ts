/** What the definitions share. Pure. */
import { getExpectedScore } from "@/lib/fide/fide-tables";
import { MIN_GAMES, type Line, type Score, type Stat, type Text, type Value } from "./types";

/** What a definition returns; its key, area and source are added to it. */
export type Made = Omit<Stat, "key" | "area" | "from"> | null;
export type At<G> = G & { at: number };
/** The games with their position in the list. */
export const placed = <G>(games: readonly G[]): At<G>[] => games.map((g, at) => ({ ...g, at }));

export const sum = (values: readonly number[]): number => values.reduce((s, v) => s + v, 0);
export const points = (games: readonly { score: Score }[]): number => sum(games.map((g) => g.score));
export const share = (games: readonly { score: Score }[]): Value => ({ kind: "share", value: games.length ? points(games) / games.length : 0, of: games.length });
export const record = (games: readonly { score: Score }[]): Value => ({
  kind: "score",
  wins: games.filter((g) => g.score === 1).length,
  draws: games.filter((g) => g.score === 0.5).length,
  losses: games.filter((g) => g.score === 0).length,
});
export const number = (value: number, digits = 0, signed = false): Value => ({ kind: "number", value, ...(digits ? { digits } : {}), ...(signed ? { signed } : {}) });
export const text = (t: Text): Value => ({ kind: "text", text: t });
export const ats = (games: readonly { at: number }[]): number[] => games.map((g) => g.at);

export function groupBy<G, K>(games: readonly G[], key: (g: G) => K | null): Map<K, G[]> {
  const out = new Map<K, G[]>();
  for (const g of games) {
    const k = key(g);
    if (k === null) continue;
    const list = out.get(k);
    if (list) list.push(g);
    else out.set(k, [g]);
  }
  return out;
}

/** A line per group with enough games: the share of points in it. */
export function shareLines<G extends { score: Score; at: number }>(games: readonly G[], groups: readonly { label: Text; of: (g: G) => boolean }[], min = MIN_GAMES): Line[] {
  return groups.flatMap(({ label, of }) => {
    const own = games.filter(of);
    return own.length < min ? [] : [{ label, value: share(own), games: ats(own) }];
  });
}

/** The longest run of games that all pass. */
export function longestRun<G>(games: readonly G[], passes: (g: G) => boolean): G[] {
  let best: G[] = [];
  let run: G[] = [];
  for (const g of games) {
    run = passes(g) ? [...run, g] : [];
    if (run.length > best.length) best = run;
  }
  return best;
}

/** The FIDE table's expectation for a rating against another (8.1.2). */
export const expected = (own: number, other: number): number => getExpectedScore(own - other);

/** The best entry by a measure; the first one of equals. */
export function bestBy<T>(list: readonly T[], measure: (t: T) => number): T | null {
  return list.reduce<T | null>((best, t) => (best === null || measure(t) > measure(best) ? t : best), null);
}

/** A statistic, or null where it rests on too few games or says nothing. */
export function made(games: readonly { at: number }[], lines: readonly Line[], min = MIN_GAMES, more: Partial<Stat> = {}): Made {
  return games.length < min || (lines.length === 0 && !more.squares) ? null : { based: games.length, games: ats(games), lines: [...lines], ...more };
}
