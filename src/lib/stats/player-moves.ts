/** What the moves and the clock times of a player's games tell. Definitions: docs/statistics.md. */
import { hasClocks, movesInTrouble, thinkingTimes } from "./clocks";
import { ENDGAME_TYPES, ROLES, type GameFacts } from "./facts";
import { openingFamily } from "./openings";
import { ats, bestBy, groupBy, made, number, placed, points, record, share, shareLines, sum, text, type At, type Made } from "./tools";
import { MIN_GAMES, type Line, type PlayerGame, type Source, type Stat, type Value } from "./types";

type G = At<PlayerGame> & { facts: GameFacts };
const part = (own: readonly unknown[], all: readonly unknown[]): Value => ({ kind: "part", value: own.length / all.length, count: own.length });
const mine = <T>(g: G, sides: { white: T; black: T }): T => sides[g.colour];
const familyOf = (g: G) => (g.facts.opening ? openingFamily(g.facts.opening) : null);
const pairing = (g: G): Value => text({ key: "gameMoves", values: { name: g.opponent.name, moves: g.facts.moves } });
const average = (values: readonly number[]) => sum(values) / values.length;

function openings(games: readonly G[]): Made {
  const list = games.filter((g) => familyOf(g));
  const families = [...groupBy(list, familyOf).entries()].sort((a, b) => b[1].length - a[1].length);
  const best = bestBy(families.filter(([, l]) => l.length >= MIN_GAMES), ([, l]) => points(l) / l.length);
  return made(list, [
    ...families.slice(0, 5).map(([name, l]) => ({ label: name, value: record(l), games: ats(l) })),
    ...(best && families.length > 1 ? [{ label: { key: "mostSuccessful" }, value: text({ key: "nameShare", values: { name: best[0], percent: Math.round((points(best[1]) / best[1].length) * 100) } }), games: ats(best[1]) }] : []),
  ]);
}
/** Shares of the games by what was played, the most frequent first. */
function firstMoves(label: string, games: readonly G[], of: (g: G) => string | null): Line[] {
  if (games.length < MIN_GAMES) return [];
  return [...groupBy(games, of).entries()].sort((a, b) => b[1].length - a[1].length).slice(0, 4).map(([move, l]) => ({ label: { key: label, values: { move } }, value: part(l, games), games: ats(l) }));
}

const DEFINITIONS: Record<string, { area: string; from: Exclude<Source, "results">; of: (games: G[]) => Made }> = {
  openingsWhite: { area: "openings", from: "moves", of: (games) => openings(games.filter((g) => g.colour === "white")) },
  openingsBlack: { area: "openings", from: "moves", of: (games) => openings(games.filter((g) => g.colour === "black")) },
  repertoire: {
    area: "openings",
    from: "moves",
    of: (games) => {
      const list = games.filter((g) => familyOf(g));
      return made(list, (["white", "black"] as const).flatMap((c) => {
        const own = list.filter((g) => g.colour === c);
        return own.length < MIN_GAMES ? [] : [{ label: { key: c === "white" ? "asWhite" : "asBlack" }, value: number(groupBy(own, familyOf).size), games: ats(own) }];
      }));
    },
  },
  firstMove: {
    area: "openings",
    from: "moves",
    of: (games) => {
      const black = (first: string) => games.filter((g) => g.colour === "black" && g.facts.first === first);
      return made(games, [
        ...firstMoves("opensWith", games.filter((g) => g.colour === "white"), (g) => g.facts.first),
        ...firstMoves("answersE4", black("e4"), (g) => g.facts.reply),
        ...firstMoves("answersD4", black("d4"), (g) => g.facts.reply),
      ]);
    },
  },
  length: {
    area: "style",
    from: "moves",
    of: (games) => {
      const win = bestBy(games.filter((g) => g.score === 1), (g) => -g.facts.plies);
      const longest = bestBy(games, (g) => g.facts.plies);
      return made(games, [
        { label: { key: "averageMoves" }, value: number(average(games.map((g) => g.facts.moves)), 1) },
        ...(win ? [{ label: { key: "shortestWin" }, value: pairing(win), games: [win.at] }] : []),
        ...(longest ? [{ label: { key: "longestGame" }, value: pairing(longest), games: [longest.at] }] : []),
      ]);
    },
  },
  mates: {
    area: "style",
    from: "moves",
    of: (games) => {
      const mates = games.filter((g) => g.facts.end === "mate");
      return made(games, [{ label: { key: "endedInMate" }, value: part(mates, games), games: ats(mates) }]);
    },
  },
  matePiece: {
    area: "style",
    from: "moves",
    of: (games) => {
      const won = games.filter((g) => g.facts.end === "mate" && g.score === 1 && g.facts.matePiece);
      return made(won, [...groupBy(won, (g) => g.facts.matePiece!).entries()].sort((a, b) => b[1].length - a[1].length).map(([role, l]) => ({ label: { key: role }, value: number(l.length), games: ats(l) })), 1);
    },
  },
  castling: {
    area: "style",
    from: "moves",
    of: (games) => made(games, shareLines(games, (["short", "long", null] as const).map((side) => ({ label: { key: side === null ? "notCastled" : side === "short" ? "castledShort" : "castledLong" }, of: (g) => mine(g, g.facts.castled) === side })))),
  },
  squares: {
    area: "style",
    from: "moves",
    of: (games) => {
      const squares = Array.from({ length: 64 }, (_, i) => sum(games.map((g) => mine(g, g.facts.squares)[i])));
      const best = squares.indexOf(Math.max(...squares));
      return made(games, [{ label: { key: "favouriteSquare" }, value: text({ key: "squareTimes", values: { square: squareName(best), count: squares[best] } }) }], MIN_GAMES, { squares });
    },
  },
  busiestPiece: {
    area: "style",
    from: "moves",
    of: (games) => {
      const counts = ROLES.map((role, i) => ({ role, count: sum(games.map((g) => mine(g, g.facts.pieces)[i])) }));
      const all = sum(counts.map((c) => c.count));
      return made(games, counts.sort((a, b) => b.count - a.count).map(({ role, count }) => ({ label: { key: role }, value: text({ key: "percent", values: { percent: Math.round((count / all) * 100) } }) })));
    },
  },
  phase: {
    area: "style",
    from: "moves",
    of: (games) => made(games, (["opening", "middlegame", "endgame"] as const).map((phase) => {
      const own = games.filter((g) => g.facts.phase === phase);
      return { label: { key: phase }, value: part(own, games), games: ats(own) };
    })),
  },
  queens: {
    area: "style",
    from: "moves",
    of: (games) => {
      const off = games.filter((g) => g.facts.queensOff !== null);
      return made(games, [
        { label: { key: "queensOff" }, value: part(off, games), games: ats(off) },
        ...(off.length >= MIN_GAMES ? [{ label: { key: "queensOffAt" }, value: number(average(off.map((g) => Math.ceil(g.facts.queensOff! / 2))), 0) }] : []),
        ...shareLines(games, [{ label: { key: "withoutQueens" }, of: (g) => g.facts.queensOff !== null }, { label: { key: "withQueens" }, of: (g) => g.facts.queensOff === null }]),
      ]);
    },
  },
  endgames: {
    area: "style",
    from: "moves",
    of: (games) => {
      const list = games.filter((g) => g.facts.endgame);
      return made(list, ENDGAME_TYPES.map((type) => ({ type, own: list.filter((g) => g.facts.endgame === type) })).filter((e) => e.own.length > 0).sort((a, b) => b.own.length - a.own.length).map(({ type, own }) => ({ label: { key: type }, value: record(own), games: ats(own) })));
    },
  },
  sacrifices: {
    area: "style",
    from: "moves",
    of: (games) => {
      const won = games.filter((g) => g.score === 1 && mine(g, g.facts.behind));
      return made(games, won.length === 0 ? [] : [{ label: { key: "wonBehind" }, value: number(won.length), games: ats(won) }]);
    },
  },
  promotions: {
    area: "style",
    from: "moves",
    of: (games) => {
      const all = games.filter((g) => mine(g, g.facts.promoted).length > 0);
      const under = all.filter((g) => mine(g, g.facts.promoted).some((r) => r !== "queen"));
      const count = (l: G[], only?: boolean) => sum(l.map((g) => mine(g, g.facts.promoted).filter((r) => !only || r !== "queen").length));
      return made(games, all.length === 0 ? [] : [{ label: { key: "promotions" }, value: number(count(all)), games: ats(all) }, ...(under.length ? [{ label: { key: "underpromotions" }, value: number(count(under, true)), games: ats(under) }] : [])]);
    },
  },
  kingWalk: {
    area: "style",
    from: "moves",
    of: (games) => {
      const best = bestBy(games, (g) => mine(g, g.facts.kingWalk));
      return best && mine(best, best.facts.kingWalk) > 0 ? made(games, [{ label: { key: "kingMoves" }, value: text({ key: "nameTimes", values: { name: best.opponent.name, count: mine(best, best.facts.kingWalk) } }), games: [best.at] }]) : null;
    },
  },
  rare: {
    area: "style",
    from: "moves",
    of: (games) => made(games, ([
      ["enPassant", (g) => mine(g, g.facts.enPassant) > 0],
      ["doubleCheck", (g) => mine(g, g.facts.doubleChecks) > 0],
      ["stalemate", (g) => g.facts.end === "stalemate"],
      ["smotheredMate", (g) => g.facts.smothered && g.score === 1],
    ] as [string, (g: G) => boolean][]).flatMap(([key, of]) => {
      const own = games.filter(of);
      return own.length === 0 ? [] : [{ label: { key }, value: text({ key: "games", values: { count: own.length } }), games: ats(own) }];
    })),
  },
  thinking: {
    area: "time",
    from: "clocks",
    of: (games) => {
      const list = games.map((g) => ({ g, times: thinkingTimes(g.facts, g.colour, g.increment) })).filter((x) => x.times.length > 0);
      const all = list.flatMap(({ g, times }) => times.map((t) => ({ ...t, g })));
      const longest = bestBy(all, (t) => t.seconds);
      return longest && made(list.map((x) => x.g), [
        { label: { key: "longestThink" }, value: text({ key: "thinkAt", values: { time: duration(longest.seconds), move: longest.move, name: longest.g.opponent.name } }), games: [longest.g.at] },
        { label: { key: "averageThink" }, value: text(duration(average(all.map((t) => t.seconds)))) },
      ]);
    },
  },
  timeTrouble: {
    area: "time",
    from: "clocks",
    of: (games) => {
      const list = games.filter((g) => hasClocks(g.facts, g.colour));
      const short = list.filter((g) => movesInTrouble(g.facts, g.colour) > 0);
      return made(list, [{ label: { key: "underAMinute" }, value: part(short, list), games: ats(short) }, ...(short.length >= MIN_GAMES ? [{ label: { key: "pointsInTrouble" }, value: share(short), games: ats(short) }] : [])]);
    },
  },
};
export const PLAYER_MOVE_STATS = Object.keys(DEFINITIONS);

/** "4:05", "1:02:10". */
export function duration(seconds: number): string {
  const s = Math.round(seconds);
  const two = (n: number) => String(n).padStart(2, "0");
  return s >= 3600 ? `${Math.floor(s / 3600)}:${two(Math.floor((s % 3600) / 60))}:${two(s % 60)}` : `${Math.floor(s / 60)}:${two(s % 60)}`;
}
export const squareName = (square: number): string => `${"abcdefgh"[square % 8]}${Math.floor(square / 8) + 1}`;

export function playerMoveStats(games: readonly PlayerGame[]): Stat[] {
  const list = placed(games).filter((g): g is G => g.facts !== null);
  return Object.entries(DEFINITIONS).flatMap(([key, { area, from, of }]) => {
    const stat = of(list);
    return stat ? [{ key, area, from, ...stat }] : [];
  });
}
