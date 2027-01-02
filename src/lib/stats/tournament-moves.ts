/** What the moves and the clock times of a tournament's games tell. Definitions: docs/statistics.md. */
import { movesInTrouble, thinkingTimes } from "./clocks";
import { ROLES, type GameFacts } from "./facts";
import { openingFamily } from "./openings";
import { duration, squareName } from "./player-moves";
import { ats, bestBy, groupBy, made, number, placed, record, sum, text, type At, type Made } from "./tools";
import { MIN_GAMES, type Source, type Stat } from "./types";
import type { TournamentGame } from "./tournament-results";

/** `white` and `black` as in the moves. */
export type MovedGame = TournamentGame & { facts: GameFacts | null; increment: number | null };
type G = At<TournamentGame> & { facts: GameFacts; increment: number | null };
const named = (g: G, key: string, more: Record<string, string | number> = {}) => text({ key, values: { white: g.white.name, black: g.black.name, moves: g.facts.moves, ...more } });
const SIDES = ["white", "black"] as const;

const DEFINITIONS: Record<string, { area: string; from: Exclude<Source, "results">; of: (games: G[]) => Made }> = {
  lengths: {
    area: "games",
    from: "moves",
    of: (games) => {
      const [short, long] = [bestBy(games.filter((g) => g.score !== 0.5), (g) => -g.facts.plies), bestBy(games, (g) => g.facts.plies)];
      return long && made(games, [
        ...(short ? [{ label: { key: "shortestDecided" }, value: named(short, "pairMoves"), games: [short.at] }] : []),
        { label: { key: "longestGame" }, value: named(long, "pairMoves"), games: [long.at] },
        { label: { key: "averageMoves" }, value: number(sum(games.map((g) => g.facts.moves)) / games.length, 1) },
      ]);
    },
  },
  popularOpenings: {
    area: "games",
    from: "moves",
    of: (games) => {
      const list = games.filter((g) => g.facts.opening);
      return made(list, [...groupBy(list, (g) => openingFamily(g.facts.opening!)).entries()].sort((a, b) => b[1].length - a[1].length).slice(0, 8).map(([name, l]) => ({ label: name, value: record(l), games: ats(l) })));
    },
  },
  longestRound: {
    area: "course",
    from: "moves",
    of: (games) => {
      const rounds = [...groupBy(games, (g) => g.round).entries()].filter(([, l]) => l.length >= MIN_GAMES);
      const mean = (l: readonly G[]) => sum(l.map((g) => g.facts.moves)) / l.length;
      const best = rounds.length < 2 ? null : bestBy(rounds, ([, l]) => mean(l));
      return best && made(best[1], [{ label: { key: "round", values: { round: best[0] } }, value: text({ key: "averageMovesOf", values: { moves: Math.round(mean(best[1])) } }) }]);
    },
  },
  totals: {
    area: "games",
    from: "moves",
    of: (games) => {
      const all = (of: (f: GameFacts) => number) => sum(games.map((g) => of(g.facts)));
      return made(games, [
        { label: { key: "allMoves" }, value: number(all((f) => f.plies)) },
        { label: { key: "allTaken" }, value: number(all((f) => sum(f.taken.white) + sum(f.taken.black))) },
        { label: { key: "allChecks" }, value: number(all((f) => f.checks.white + f.checks.black)) },
      ]);
    },
  },
  graveyard: {
    area: "games",
    from: "moves",
    of: (games) => made(games, ROLES.filter((r) => r !== "king").map((role) => ({ role, count: sum(games.map((g) => g.facts.taken.white[ROLES.indexOf(role)] + g.facts.taken.black[ROLES.indexOf(role)])) })).sort((a, b) => b.count - a.count).map(({ role, count }) => ({ label: { key: role }, value: number(count) }))),
  },
  popularSquares: {
    area: "games",
    from: "moves",
    of: (games) => {
      const squares = Array.from({ length: 64 }, (_, i) => sum(games.map((g) => g.facts.squares.white[i] + g.facts.squares.black[i])));
      const best = squares.indexOf(Math.max(...squares));
      return made(games, [{ label: { key: "favouriteSquare" }, value: text({ key: "squareTimes", values: { square: squareName(best), count: squares[best] } }) }], MIN_GAMES, { squares });
    },
  },
  fastestMate: {
    area: "games",
    from: "moves",
    of: (games) => {
      const mates = games.filter((g) => g.facts.end === "mate");
      const best = bestBy(mates, (g) => -g.facts.plies);
      return best && made(mates, [{ value: named(best, "pairMoves"), games: [best.at] }], 1);
    },
  },
  longestEndgame: {
    area: "games",
    from: "moves",
    of: (games) => {
      const list = games.filter((g) => g.facts.endgamePlies > 0);
      const best = bestBy(list, (g) => g.facts.endgamePlies);
      return best && made(list, [{ value: named(best, "pairMoves", { moves: Math.ceil(best.facts.endgamePlies / 2) }), games: [best.at] }]);
    },
  },
  longestThink: {
    area: "games",
    from: "clocks",
    of: (games) => {
      const list = games.map((g) => ({ g, times: SIDES.flatMap((side) => thinkingTimes(g.facts, side, g.increment).map((t) => ({ ...t, side }))) })).filter((x) => x.times.length > 0);
      const best = bestBy(list.flatMap(({ g, times }) => times.map((t) => ({ ...t, g }))), (t) => t.seconds);
      return best && made(list.map((x) => x.g), [{ value: text({ key: "thinkAt", values: { time: duration(best.seconds), move: best.move, name: best.g[best.side].name } }), games: [best.g.at] }]);
    },
  },
  timeThriller: {
    area: "games",
    from: "clocks",
    of: (games) => {
      const list = games.filter((g) => g.facts.clocks);
      const count = (g: G) => movesInTrouble(g.facts, "white") + movesInTrouble(g.facts, "black");
      const best = bestBy(list, count);
      return best && count(best) > 0 ? made(list, [{ value: named(best, "pairTrouble", { count: count(best) }), games: [best.at] }]) : null;
    },
  },
};
export const TOURNAMENT_MOVE_STATS = Object.keys(DEFINITIONS);

export function tournamentMoveStats(games: readonly MovedGame[]): Stat[] {
  const list = placed(games).filter((g): g is G => g.facts !== null);
  return Object.entries(DEFINITIONS).flatMap(([key, { area, from, of }]) => {
    const stat = of(list);
    return stat ? [{ key, area, from, ...stat }] : [];
  });
}
