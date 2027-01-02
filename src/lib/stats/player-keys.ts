/** Every statistic of a player there is, for the choice of favourites. Server only (the opening table is large). */
import { PLAYER_MOVE_STATS } from "./player-moves";
import { PLAYER_RESULT_STATS } from "./player-results";

export const PLAYER_STATS: readonly string[] = [...PLAYER_RESULT_STATS, ...PLAYER_MOVE_STATS];
/** On top until the player chose others. */
export const TOP_STATS: readonly string[] = ["bestTournament", "streaks", "giants", "openingsWhite"];
