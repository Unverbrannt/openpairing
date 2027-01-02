// The requests of a local-folder broadcast.

import type { PreviewGame } from "@/lib/broadcast/preview";
import type { ResultEntry } from "@/lib/broadcast/suggestion";
import { apiFetch, type ApiFetchOptions, type ApiResult } from "@/lib/client/api-fetch";

type FetchImpl = ApiFetchOptions["fetchImpl"];

const base = (tournamentId: string) => `/api/tournaments/${tournamentId}/broadcast`;

/** Where the games would go; nothing is written. */
export function previewFolderGames(
  tournamentId: string,
  body: { pgn: string; roundId: string | null; offset: number },
  fetchImpl?: FetchImpl,
): Promise<ApiResult<{ games: PreviewGame[] }>> {
  return apiFetch(`${base(tournamentId)}/preview`, { method: "POST", body, fetchImpl });
}

export function createFolderSource(
  tournamentId: string,
  values: { pollSeconds: number; /** A LiveChess on this computer instead of a folder. */ url?: string; roundId: string | null; offset: number },
  fetchImpl?: FetchImpl,
): Promise<ApiResult<{ id: string }>> {
  return apiFetch(`${base(tournamentId)}/sources`, {
    method: "POST",
    body: {
      ...(values.url ? { kind: "LIVECHESS", url: values.url } : { kind: "LOCAL_FOLDER" }),
      pollSeconds: values.pollSeconds,
      roundId: values.roundId,
      boardMapping: values.offset !== 0 ? { offset: values.offset } : null,
    },
    fetchImpl,
  });
}

/** The changed games only. */
export function pushFolderGames(tournamentId: string, sourceId: string, pgn: string, fetchImpl?: FetchImpl): Promise<ApiResult<undefined>> {
  return apiFetch(`${base(tournamentId)}/sources/${sourceId}/push`, { method: "POST", body: { pgn }, parse: "none", fetchImpl });
}

/** Nothing changed, but the boards are still read here. */
export function pushAlive(tournamentId: string, sourceId: string, fetchImpl?: FetchImpl): Promise<ApiResult<undefined>> {
  return apiFetch(`${base(tournamentId)}/sources/${sourceId}/push`, { method: "POST", body: { alive: true }, parse: "none", errorBody: "lenient", fetchImpl });
}

/** The arbiter confirms a result the PGN ends with. */
export function enterSuggestedResult(tournamentId: string, roundNumber: number, entry: ResultEntry, fetchImpl?: FetchImpl): Promise<ApiResult<undefined>> {
  return apiFetch(`/api/tournaments/${tournamentId}/rounds/${roundNumber}`, { method: "PATCH", body: entry, parse: "none", fetchImpl });
}
