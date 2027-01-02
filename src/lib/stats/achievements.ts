/**
 * What a player may be proud of, each with its day and its game. Read from
 * the games every time: a correction gives and takes them. Nothing is kept
 * for losses. Pure.
 */
import { GIANT_DIFFERENCE } from "./player-results";
import { MIN_GAMES, type PlayerGame } from "./types";

export const ACHIEVEMENTS = ["firstTournamentWin", "hundredGames", "giantSlayer", "fiveInARow", "unbeatenTournament"] as const;
export type AchievementKey = (typeof ACHIEVEMENTS)[number];
export interface Achievement {
  key: AchievementKey;
  day: string | null;
  tournament: string;
  /** Position in the list of games: the one it was reached with. */
  game: number;
}
export const WINS_IN_A_ROW = 5;

/** `firstWin`: the first tournament won, by its id. In playing order, each once: when it was first reached. */
export function achievementsOf(games: readonly PlayerGame[], firstWin: string | null): Achievement[] {
  const reached = (key: AchievementKey, game: number): Achievement[] => (game < 0 ? [] : [{ key, day: games[game].day, tournament: games[game].tournament.name, game }]);
  const lastOf = (id: string) => games.findLastIndex((g) => g.tournament.id === id);
  let run = 0;
  const fifth = games.findIndex((g) => (run = g.score === 1 ? run + 1 : 0) === WINS_IN_A_ROW);
  const unbeaten = [...new Set(games.filter((g) => g.tournament.completed).map((g) => g.tournament.id))].find((id) => {
    const own = games.filter((g) => g.tournament.id === id);
    return own.length >= MIN_GAMES && own.every((g) => g.score > 0);
  });
  return [
    ...(firstWin ? reached("firstTournamentWin", lastOf(firstWin)) : []),
    ...reached("hundredGames", games.length >= 100 ? 99 : -1),
    ...reached("giantSlayer", games.findIndex((g) => g.score === 1 && g.rating > 0 && g.opponent.rating - g.rating >= GIANT_DIFFERENCE)),
    ...reached("fiveInARow", fifth),
    ...(unbeaten ? reached("unbeatenTournament", lastOf(unbeaten)) : []),
  ];
}
