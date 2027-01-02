/** What the results of a tournament tell. Definitions: docs/statistics.md. */
import { getRatingDifference } from "@/lib/fide/fide-tables";
import { ats, bestBy, groupBy, made, number, placed, sum, text, type At, type Made } from "./tools";
import { MIN_GAMES, type Line, type Score, type Stat } from "./types";

export interface Entrant {
  id: string;
  name: string;
  club: string | null;
  rating: number;
  startingRank: number;
  birthYear: number | null;
}
export interface TournamentGame {
  id: string;
  round: number;
  board: number;
  tiebreak: boolean;
  white: { id: string; name: string; rating: number };
  black: { id: string; name: string; rating: number };
  /** White's points. */
  score: Score;
}
/** The table after a round, best first. */
export interface RoundTable {
  round: number;
  /** Every game of it is over. */
  finished: boolean;
  rows: { id: string; name: string; rank: number; points: number }[];
}
export interface Edition {
  name: string;
  year: number;
  players: number;
  rating: number | null;
}
export interface TournamentInput {
  games: readonly TournamentGame[];
  entrants: readonly Entrant[];
  /** Empty: no table that runs through (a knockout, groups, several stages). */
  tables: readonly RoundTable[];
  rounds: number;
  /** What a win gives in the table. */
  win: number | null;
  year: number | null;
  editions: readonly Edition[];
}

type G = At<TournamentGame>;
/** White wins, draws, Black wins. */
const colours = (games: readonly G[]) => ({ kind: "score" as const, wins: games.filter((g) => g.score === 1).length, draws: games.filter((g) => g.score === 0.5).length, losses: games.filter((g) => g.score === 0).length });
const pair = (g: TournamentGame) => text({ key: "pairing", values: { white: g.white.name, whiteRating: g.white.rating || "–", black: g.black.name, blackRating: g.black.rating || "–" } });
const bothRated = (g: TournamentGame) => g.white.rating > 0 && g.black.rating > 0;
/** How much weaker the winner was; draws are no surprise here. */
const surprise = (g: TournamentGame) => (g.score === 0.5 || !bothRated(g) ? 0 : g.score === 1 ? g.black.rating - g.white.rating : g.white.rating - g.black.rating);
const biggestSurprise = (games: readonly G[]) => bestBy(games.filter((g) => surprise(g) > 0), surprise);
const nameOf = (names: readonly string[]) => text(names.join(" · "));
const average = (values: readonly number[]) => Math.round(sum(values) / values.length);

interface Seen { id: string; name: string; rating: number; games: (G & { mine: Score; against: number })[] }
function byPlayer(games: readonly G[]): Seen[] {
  const players = new Map<string, Seen>();
  for (const g of games) {
    for (const [me, other, mine] of [[g.white, g.black, g.score], [g.black, g.white, (1 - g.score) as Score]] as const) {
      const own = players.get(me.id) ?? { ...me, games: [] };
      own.games.push({ ...g, mine, against: other.rating });
      players.set(me.id, own);
    }
  }
  return [...players.values()];
}
const gain = (p: Seen) => Math.floor(sum(p.games.map((g) => g.against)) / p.games.length + 0.5) + getRatingDifference(sum(p.games.map((g) => g.mine)) / p.games.length) - p.rating;
/** Games after which "unbeaten" and "every point" say something. */
const MIN_UNBEATEN = 3;
/** Members of a group or a club before it is counted. */
export const MIN_CLUB = 3;
export const MIN_AGE_GROUP = 5;
/** More names than this are only counted. */
const MAX_NAMES = 12;

const AGE_GROUPS: readonly [string, number, number][] = [["under13", 0, 12], ["teens", 13, 17], ["adults", 18, 39], ["middle", 40, 59], ["seniors", 60, 200]];

const DEFINITIONS: Record<string, { area: string; of: (input: TournamentInput, games: G[]) => Made }> = {
  colours: {
    area: "course",
    of: (_, games) => made(games, [
      { label: { key: "allGames" }, value: colours(games) },
      ...[...groupBy(games, (g) => g.round).entries()].sort(([a], [b]) => a - b).map(([round, list]) => ({ label: { key: "round", values: { round } }, value: colours(list), games: ats(list) })),
    ]),
  },
  surprises: {
    area: "highlights",
    of: (_, games) => {
      const best = biggestSurprise(games);
      const rounds = [...groupBy(games, (g) => g.round).entries()].sort(([a], [b]) => a - b).flatMap(([round, list]) => {
        const own = biggestSurprise(list);
        return own ? [{ label: { key: "round", values: { round } }, value: pair(own), games: [own.at] }] : [];
      });
      return best && made(games.filter(bothRated), [{ label: { key: "wholeTournament" }, value: pair(best), games: [best.at] }, ...(rounds.length > 1 ? rounds : [])], 1);
    },
  },
  playerOfTournament: {
    area: "highlights",
    of: (_, games) => {
      const best = bestBy(byPlayer(games.filter(bothRated)).filter((p) => p.games.length >= MIN_GAMES), gain);
      return best && made(best.games, [{ value: text(best.name) }, { label: { key: "performance" }, value: number(gain(best) + best.rating) }, { label: { key: "aboveRating" }, value: number(gain(best), 0, true) }]);
    },
  },
  climber: {
    area: "highlights",
    of: ({ tables, entrants }, games) => {
      const now = tables.at(-1);
      if (!now) return null;
      const start = new Map(entrants.map((e) => [e.id, e.startingRank]));
      const best = bestBy(now.rows.filter((r) => start.has(r.id)), (r) => start.get(r.id)! - r.rank);
      if (!best || start.get(best.id)! - best.rank < 1) return null;
      const own = games.filter((g) => g.white.id === best.id || g.black.id === best.id);
      return made(own, [{ value: text(best.name) }, { value: text({ key: "fromTo", values: { from: start.get(best.id)!, to: best.rank } }) }], 1);
    },
  },
  progress: {
    area: "course",
    of: ({ tables }, games) => {
      if (tables.length < 2) return null;
      const top = tables.at(-1)!.rows.slice(0, 5);
      return made(games, [{ label: { key: "leader" }, value: text(top[0].name) }], MIN_GAMES, {
        series: top.map(({ id, name }) => ({ name, values: tables.map((t) => t.rows.find((r) => r.id === id)?.rank ?? null) })),
      });
    },
  },
  lead: {
    area: "course",
    of: ({ tables }, games) => {
      const done = tables.filter((t) => t.finished);
      if (done.length < 2) return null;
      const leaders = done.map((t) => new Set(t.rows.filter((r) => r.rank === 1).map((r) => r.id)));
      // A change: nobody who led before leads now.
      const changes = leaders.filter((now, i) => i > 0 && ![...now].some((id) => leaders[i - 1].has(id))).length;
      let longest = { id: "", rounds: 0 };
      for (const id of new Set(leaders.flatMap((l) => [...l]))) {
        let run = 0;
        for (const l of leaders) {
          run = l.has(id) ? run + 1 : 0;
          if (run > longest.rounds) longest = { id, rounds: run };
        }
      }
      return made(games, [
        { label: { key: "leadChanges" }, value: number(changes) },
        { label: { key: "longestLead" }, value: text({ key: "nameRounds", values: { name: done.at(-1)!.rows.find((r) => r.id === longest.id)?.name ?? "–", count: longest.rounds } }) },
      ]);
    },
  },
  tension: {
    area: "course",
    of: ({ tables, rounds, win }, games) => {
      const before = tables.find((t) => t.finished && t.round === rounds - 1);
      if (!before || win === null || rounds < 3) return null;
      const best = before.rows[0].points;
      const still = before.rows.filter((r) => r.points + win >= best);
      return made(games.filter((g) => g.round < rounds), [{ label: { key: "couldStillWin" }, value: number(still.length) }, ...(still.length <= MAX_NAMES ? [{ value: nameOf(still.map((r) => r.name)) }] : [])]);
    },
  },
  jump: {
    area: "course",
    of: ({ tables }, games) => {
      const jumps = tables.slice(1).flatMap((t, i) => t.rows.flatMap((r) => {
        const was = tables[i].rows.find((x) => x.id === r.id);
        return was ? [{ name: r.name, id: r.id, round: t.round, from: was.rank, to: r.rank }] : [];
      }));
      const best = bestBy(jumps.filter((j) => j.from > j.to), (j) => j.from - j.to);
      return best && made(games, [
        { label: { key: "round", values: { round: best.round } }, value: text(best.name), games: ats(games.filter((g) => g.round === best.round && (g.white.id === best.id || g.black.id === best.id))) },
        { value: text({ key: "fromTo", values: { from: best.from, to: best.to } }) },
      ]);
    },
  },
  unbeaten: {
    area: "course",
    of: (_, games) => {
      const all = byPlayer(games).filter((p) => p.games.length >= MIN_UNBEATEN);
      const list = (key: string, own: Seen[]): Line[] => (own.length === 0 ? [] : [{ label: { key }, value: own.length > MAX_NAMES ? number(own.length) : nameOf(own.map((p) => p.name)) }]);
      return made(games, [...list("perfect", all.filter((p) => p.games.every((g) => g.mine === 1))), ...list("unbeaten", all.filter((p) => p.games.every((g) => g.mine > 0)))]);
    },
  },
  fighting: {
    area: "course",
    of: (_, games) => {
      const rounds = [...groupBy(games, (g) => g.round).entries()].filter(([, l]) => l.length >= MIN_GAMES);
      const draws = (l: readonly G[]) => l.filter((g) => g.score === 0.5).length / l.length;
      const best = rounds.length < 2 ? null : bestBy(rounds, ([, l]) => -draws(l));
      return best && made(best[1], [{ label: { key: "round", values: { round: best[0] } }, value: text({ key: "drawShare", values: { percent: Math.round(draws(best[1]) * 100) } }) }]);
    },
  },
  clubs: {
    area: "field",
    of: ({ entrants }, games) => {
      const own = new Map(entrants.map((e) => [e.id, e.club]));
      const list = [...groupBy(entrants, (e) => e.club).entries()].filter(([, members]) => members.length >= MIN_CLUB);
      const score = (members: readonly Entrant[]) => {
        const ids = new Set(members.map((m) => m.id));
        return sum(games.map((g) => (ids.has(g.white.id) ? g.score : 0) + (ids.has(g.black.id) ? 1 - g.score : 0))) / members.length;
      };
      const ranked = list.map(([club, members]) => ({ club: club!, members, score: score(members) })).sort((a, b) => b.score - a.score).slice(0, 10);
      return made(games.filter((g) => ranked.some((c) => c.club === own.get(g.white.id) || c.club === own.get(g.black.id))), ranked.map((c) => ({ label: { key: "clubMembers", values: { club: c.club, count: c.members.length } }, value: number(c.score, 2) })));
    },
  },
  clubCount: {
    area: "field",
    of: ({ entrants }, games) => {
      const clubs = [...groupBy(entrants, (e) => e.club).entries()] as [string, Entrant[]][];
      if (clubs.length < 2) return null;
      const largest = bestBy(clubs, ([, m]) => m.length)!;
      const rated = clubs.map(([club, m]) => ({ club, ratings: m.map((x) => x.rating).filter((r) => r > 0) })).filter((c) => c.ratings.length >= MIN_CLUB);
      const strongest = bestBy(rated, (c) => average(c.ratings));
      return made(games, [
        { label: { key: "clubs" }, value: number(clubs.length) },
        ...(largest[1].length > 1 ? [{ label: { key: "largestClub" }, value: text({ key: "clubMembers", values: { club: largest[0], count: largest[1].length } }) }] : []),
        ...(strongest ? [{ label: { key: "strongestClub" }, value: text({ key: "nameRating", values: { name: strongest.club, rating: average(strongest.ratings) } }) }] : []),
      ], 0);
    },
  },
  ratings: {
    area: "field",
    of: ({ entrants }, games) => {
      const list = entrants.map((e) => e.rating).filter((r) => r > 0);
      if (list.length < MIN_GAMES) return null;
      const step = (r: number) => Math.floor(r / 200) * 200;
      const steps = [...groupBy(list, step).entries()].sort(([a], [b]) => a - b);
      return made(games, [{ label: { key: "averageRating" }, value: number(average(list)) }, ...steps.map(([from, own]) => ({ label: `${from}–${from + 199}`, value: { kind: "part" as const, value: own.length / list.length, count: own.length } }))], 0);
    },
  },
  ages: {
    area: "field",
    of: ({ entrants, year }, games) => {
      if (year === null) return null;
      const ages = entrants.flatMap((e) => (e.birthYear ? [year - e.birthYear] : []));
      const groups = AGE_GROUPS.map(([key, from, to]) => ({ key, count: ages.filter((a) => a >= from && a <= to).length })).filter((g) => g.count >= MIN_AGE_GROUP);
      return made(games, groups.map((g) => ({ label: { key: g.key }, value: text({ key: "people", values: { count: g.count } }) })), 0);
    },
  },
  closest: {
    area: "games",
    of: (_, games) => {
      const list = games.filter(bothRated);
      const gap = (g: TournamentGame) => Math.abs(g.white.rating - g.black.rating);
      // Of equally close games the stronger pair.
      const near = bestBy(list, (g) => -gap(g) * 10000 + g.white.rating + g.black.rating);
      const far = bestBy(list, gap);
      return near && far && made(list, [{ label: { key: "closestPair" }, value: pair(near), games: [near.at] }, { label: { key: "widestPair" }, value: pair(far), games: [far.at] }]);
    },
  },
  editions: {
    area: "field",
    of: ({ editions, entrants }, games) => {
      if (editions.length === 0) return null;
      const list = entrants.map((e) => e.rating).filter((r) => r > 0);
      const line = (label: Line["label"], players: number, rating: number | null): Line => ({ label, value: text({ key: rating ? "edition" : "people", values: rating ? { count: players, rating } : { count: players } }) });
      return made(games, [line({ key: "thisTime" }, entrants.length, list.length ? average(list) : null), ...editions.map((e) => line(String(e.year), e.players, e.rating))], 0);
    },
  },
};
export const TOURNAMENT_RESULT_STATS = Object.keys(DEFINITIONS);

export function tournamentResultStats(input: TournamentInput): Stat[] {
  const games = placed(input.games);
  return Object.entries(DEFINITIONS).flatMap(([key, { area, of }]) => {
    const stat = of(input, games);
    return stat ? [{ key, area, from: "results" as const, ...stat }] : [];
  });
}

/** "The round in numbers": a few lines on one round; null before its first result. */
export function roundInNumbers(input: TournamentInput, round?: number): (Made & { round: number }) | null {
  const all = placed(input.games);
  const no = round ?? Math.max(0, ...all.map((g) => g.round));
  const games = all.filter((g) => g.round === no);
  if (games.length === 0) return null;
  const surprising = biggestSurprise(games);
  const table = input.tables.find((t) => t.round === no);
  const leaders = table?.rows.filter((r) => r.rank === 1) ?? [];
  const rated = games.filter(bothRated);
  return {
    round: no,
    ...made(games, [
      { label: { key: "gamesPlayed" }, value: number(games.length) },
      { label: { key: "whiteDrawBlack" }, value: colours(games) },
      ...(surprising ? [{ label: { key: "biggestSurprise" }, value: pair(surprising), games: [surprising.at] }] : []),
      ...(rated.length >= MIN_GAMES ? [{ label: { key: "averageRating" }, value: number(average(rated.flatMap((g) => [g.white.rating, g.black.rating]))) }] : []),
      ...(leaders.length > 0 && leaders.length <= 3 ? [{ label: { key: "leader" }, value: text({ key: "namePoints", values: { name: leaders.map((l) => l.name).join(" · "), points: leaders[0].points } }) }] : []),
    ], 1)!,
  };
}

