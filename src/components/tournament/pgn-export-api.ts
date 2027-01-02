/** The pairings of a round as PGN (`GET …/export/pgn`): what there is, and the address of the file. */
import { apiFetch, type ApiFetchOptions, type ApiResult } from "@/lib/client/api-fetch";

export interface PgnExportCheck {
  rounds: number[];
  round: number | null;
  games: { board: number; gameNo: number | null; white: string; black: string; result: string | null; hasMoves: boolean }[];
}

export function pgnExportUrl(tournamentId: string, choice: { round: number; boards: readonly number[] | null; files: "one" | "zip" }): string {
  return `/api/tournaments/${tournamentId}/export/pgn?round=${choice.round}&files=${choice.files}${choice.boards ? `&boards=${choice.boards.join(",")}` : ""}`;
}

/** Without a round: the latest one with pairings. */
export function checkPgnExport(tournamentId: string, round?: number, fetchImpl?: ApiFetchOptions["fetchImpl"]): Promise<ApiResult<PgnExportCheck>> {
  return apiFetch<PgnExportCheck>(`/api/tournaments/${tournamentId}/export/pgn?check=1${round ? `&round=${round}` : ""}`, { fetchImpl });
}
