/** The filters of a profile's games: the same for the list and the PGN. Pure. */
import type { ProfileGame } from "./games";

export const GAME_FILTERS = ["tournament", "opponent", "colour", "result", "format", "opening", "from", "to"] as const;
export type GameFilters = Partial<Record<(typeof GAME_FILTERS)[number], string>>;

/** An empty value is no filter. */
export function readGameFilters(get: (name: string) => string | null | undefined): GameFilters {
  return Object.fromEntries(GAME_FILTERS.flatMap((name) => (get(name) ? [[name, get(name)!]] : [])));
}

type Filterable = Pick<ProfileGame, "opponent" | "colour" | "format" | "result" | "family" | "day"> & { tournament: { id: string } };

/** From the player's side. */
export const outcomeOf = (g: Pick<ProfileGame, "result" | "colour">): "win" | "draw" | "loss" => (g.result === "1/2-1/2" ? "draw" : (g.result === "1-0") === (g.colour === "white") ? "win" : "loss");

export function filterGames<G extends Filterable>(games: readonly G[], f: GameFilters): G[] {
  return games.filter(
    (g) =>
      (!f.tournament || g.tournament.id === f.tournament) &&
      (!f.opponent || g.opponent === f.opponent) &&
      (!f.colour || g.colour === f.colour) &&
      (!f.result || outcomeOf(g) === f.result) &&
      (!f.format || g.format === f.format) &&
      (!f.opening || g.family === f.opening) &&
      (!f.from || (g.day !== null && g.day >= f.from)) &&
      (!f.to || (g.day !== null && g.day <= f.to)),
  );
}

export const gameQuery = (f: GameFilters, more: Record<string, string> = {}): string => new URLSearchParams({ ...f, ...more }).toString();
