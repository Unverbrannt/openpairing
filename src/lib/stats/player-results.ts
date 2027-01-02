/**
 * What a player's results tell. Every definition stands in docs/statistics.md
 * and, for the reader, in `stats.help.<key>`.
 */
import { getRatingDifference } from "@/lib/fide/fide-tables";
import { ats, bestBy, expected, groupBy, longestRun, made, number, placed, points, record, share, shareLines, sum, text, type At, type Made } from "./tools";
import { MIN_GAMES, type PlayerGame, type Stat } from "./types";

type G = At<PlayerGame>;

/** From this difference on an opponent is stronger or weaker. */
export const CLEAR_DIFFERENCE = 50;
export const GIANT_DIFFERENCE = 200;
/** Games against one person before a balance says something. */
export const MIN_MEETINGS = 3;

const rated = (games: readonly G[]): G[] => games.filter((g) => g.rating > 0 && g.opponent.rating > 0);
const byTournament = (games: readonly G[]) => [...groupBy(games, (g) => g.tournament.id).values()];

/** Average of the opponents + the FIDE table's difference, as the TPR of the standings. */
export function performance(games: readonly { score: PlayerGame["score"]; opponent: { rating: number } }[]): number {
  return Math.floor(sum(games.map((g) => g.opponent.rating)) / games.length + 0.5) + getRatingDifference(points(games) / games.length);
}

const meetings = (games: readonly G[]) => [...groupBy(games, (g) => g.opponent.key).values()].filter((list) => list.length >= MIN_MEETINGS);
const against = (list: readonly G[]): Made => made(list, [{ label: list[list.length - 1].opponent.name, value: record(list) }], MIN_MEETINGS);
const rate = (list: readonly G[]) => points(list) / list.length;

const DEFINITIONS: Record<string, { area: string; of: (games: G[]) => Made }> = {
  expectation: {
    area: "overview",
    of: (games) => {
      const list = rated(games);
      const hoped = sum(list.map((g) => expected(g.rating, g.opponent.rating)));
      return made(list, [
        { label: { key: "scored" }, value: number(points(list), 1) },
        { label: { key: "expected" }, value: number(hoped, 1) },
        { label: { key: "difference" }, value: number(points(list) - hoped, 1, true) },
      ]);
    },
  },
  form: {
    area: "overview",
    of: (games) => {
      const last = games.slice(-10);
      return games.length <= 10 ? null : made(games, [{ label: { key: "lastTen" }, value: share(last), games: ats(last) }, { label: { key: "allGames" }, value: share(games) }]);
    },
  },
  bestTournament: {
    area: "overview",
    of: (games) => {
      const gain = (list: readonly G[]) => performance(list) - list[0].rating;
      const best = bestBy(byTournament(rated(games)).filter((list) => list.length >= MIN_GAMES), gain);
      return best && made(best, [
        { value: text(best[0].tournament.name) },
        { label: { key: "performance" }, value: number(performance(best)) },
        { label: { key: "aboveRating" }, value: number(gain(best), 0, true) },
      ]);
    },
  },
  streaks: {
    area: "overview",
    of: (games) => {
      const runs = ([["winsInARow", (g) => g.score === 1], ["unbeatenInARow", (g) => g.score > 0], ["withoutDrawInARow", (g) => g.score !== 0.5]] as [string, (g: G) => boolean][]).map(([key, passes]) => [key, longestRun(games, passes)] as const);
      return made(games, runs.filter(([, run]) => run.length >= 2).map(([key, run]) => ({ label: { key }, value: number(run.length), games: ats(run) })));
    },
  },
  formats: {
    area: "overview",
    of: (games) => made(games, shareLines(games, (["STANDARD", "RAPID", "BLITZ"] as const).map((f) => ({ label: { key: f }, of: (g) => g.format === f })))),
  },
  strength: {
    area: "opponents",
    of: (games) => {
      const gap = (g: G) => g.opponent.rating - g.rating;
      const list = rated(games);
      return made(list, shareLines(list, [
        { label: { key: "stronger" }, of: (g) => gap(g) >= CLEAR_DIFFERENCE },
        { label: { key: "equal" }, of: (g) => Math.abs(gap(g)) < CLEAR_DIFFERENCE },
        { label: { key: "weaker" }, of: (g) => gap(g) <= -CLEAR_DIFFERENCE },
      ]));
    },
  },
  giants: {
    area: "opponents",
    of: (games) => {
      const list = rated(games).filter((g) => g.opponent.rating - g.rating >= GIANT_DIFFERENCE);
      const won = list.filter((g) => g.score === 1);
      const best = bestBy(won, (g) => g.opponent.rating - g.rating);
      return best && made(won, [
        { label: { key: "giantWins" }, value: number(won.length) },
        { label: { key: "biggest" }, value: text({ key: "nameRating", values: { name: best.opponent.name, rating: best.opponent.rating } }), games: [best.at] },
      ], 1);
    },
  },
  nemesis: {
    area: "opponents",
    of: (games) => {
      const worst = bestBy(meetings(games).filter((l) => rate(l) < 0.5), (l) => -rate(l) * 1000 + l.length);
      return worst && against(worst);
    },
  },
  favourite: {
    area: "opponents",
    of: (games) => {
      const best = bestBy(meetings(games).filter((l) => rate(l) > 0.5), (l) => rate(l) * 1000 + l.length);
      return best && against(best);
    },
  },
  rival: {
    area: "opponents",
    of: (games) => {
      const most = bestBy(meetings(games), (l) => l.length * 1000 - Math.abs(rate(l) - 0.5));
      return most && against(most);
    },
  },
  settled: {
    area: "opponents",
    of: (games) => {
      const lost = new Set<string>();
      const back = games.filter((g) => {
        const settles = g.score === 1 && lost.delete(g.opponent.key);
        if (g.score === 0) lost.add(g.opponent.key);
        return settles;
      });
      return made(back, [{ label: { key: "settledWins" }, value: number(back.length) }], 1);
    },
  },
  roundForm: {
    area: "time",
    of: (games) => {
      const list = games.filter((g) => !g.tiebreak);
      return made(list, shareLines(list, [
        { label: { key: "firstRound" }, of: (g) => g.round === 1 },
        { label: { key: "middleRounds" }, of: (g) => g.round > 1 && !g.lastRound },
        { label: { key: "lastRound" }, of: (g) => g.lastRound && g.round > 1 },
      ]));
    },
  },
  start: {
    area: "time",
    of: (games) => {
      const list = games.filter((g) => g.round <= 2 && !g.tiebreak);
      return made(list, [{ label: { key: "firstTwoRounds" }, value: share(list) }]);
    },
  },
  comeback: {
    area: "time",
    of: (games) => {
      const after = byTournament(games).flatMap((list) => list.filter((g, i) => i > 0 && list[i - 1].score === 0));
      return made(after, [{ label: { key: "afterLoss" }, value: share(after) }]);
    },
  },
  deciders: {
    area: "time",
    of: (games) => {
      const list = games.filter((g) => g.tiebreak || (g.lastRound && g.round > 1));
      return made(list, [
        ...(["tiebreakGames", "lastRounds"] as const).flatMap((key) => {
          const own = list.filter((g) => g.tiebreak === (key === "tiebreakGames"));
          return own.length ? [{ label: { key }, value: record(own), games: ats(own) }] : [];
        }),
      ]);
    },
  },
  dayTime: {
    area: "time",
    of: (games) => {
      const list = games.filter((g) => g.clock !== null);
      return made(list, shareLines(list, [
        { label: { key: "morning" }, of: (g) => g.clock! < 12 * 60 },
        { label: { key: "afternoon" }, of: (g) => g.clock! >= 12 * 60 && g.clock! < 17 * 60 },
        { label: { key: "evening" }, of: (g) => g.clock! >= 17 * 60 },
      ]));
    },
  },
  doubleRounds: {
    area: "time",
    of: (games) => {
      // Only a schedule says which games were played on one day.
      const days = [...groupBy(games, (g) => (g.clock === null ? null : `${g.tournament.id} ${g.day}`)).values()].filter((l) => new Set(l.map((g) => g.round)).size > 1);
      const nth = (n: number) => days.flatMap((l) => l.filter((g) => [...new Set(l.map((x) => x.round))][n] === g.round));
      const [first, second] = [nth(0), nth(1)];
      return made([...first, ...second].sort((a, b) => a.at - b.at), [
        { label: { key: "firstOfDay" }, value: share(first), games: ats(first) },
        { label: { key: "secondOfDay" }, value: share(second), games: ats(second) },
      ], 2 * MIN_GAMES);
    },
  },
  active: {
    area: "time",
    of: (games) => {
      const list = games.filter((g) => g.day !== null);
      const most = (length: number) => bestBy([...groupBy(list, (g) => g.day!.slice(0, length)).entries()], ([, l]) => l.length);
      const [year, month] = [most(4), most(7)];
      return year && month && made(list, [
        { label: { key: "year", values: { year: year[0] } }, value: text({ key: "games", values: { count: year[1].length } }), games: ats(year[1]) },
        { label: { key: "month", values: { month: month[0] } }, value: text({ key: "games", values: { count: month[1].length } }), games: ats(month[1]) },
      ]);
    },
  },
  board: {
    area: "time",
    of: (games) => {
      const boards = [...groupBy(games, (g) => g.board).entries()].filter(([, l]) => l.length >= MIN_GAMES);
      const best = boards.length < 2 ? null : bestBy(boards, ([, l]) => rate(l) * 1000 + l.length);
      return best && made(best[1], [{ label: { key: "boardNo", values: { board: best[0] } }, value: share(best[1]) }]);
    },
  },
};

/** Statistics nobody but the player sees unless they say so. */
export const PRIVATE_STATS: readonly string[] = ["nemesis"];
export const PLAYER_RESULT_STATS = Object.keys(DEFINITIONS);

export function playerResultStats(games: readonly PlayerGame[]): Stat[] {
  const list = placed(games);
  return Object.entries(DEFINITIONS).flatMap(([key, { area, of }]) => {
    const stat = of(list);
    return stat ? [{ key, area, from: "results" as const, ...stat }] : [];
  });
}
