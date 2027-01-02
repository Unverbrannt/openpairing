import { apiFetch } from "@/lib/client/api-fetch";
import type { PlayerDetails, RatingStates } from "@/lib/player-details/fields";

export const savePlayerDetails = (details: PlayerDetails) =>
  apiFetch<{ details: PlayerDetails; states: RatingStates }>("/api/account/player-details", { method: "PUT", body: details, errorBody: "lenient" });
