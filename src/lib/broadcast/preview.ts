// What a folder's games would be matched to, before anything is broadcast
// (docs/plans/broadcast-local-folder-and-pgn-export.md). Reads only.

import { db } from "@/lib/db";
import { BROADCAST_TOURNAMENT_SELECT, matchGamesToRounds } from "./ingest";
import { parseMultiGamePgn } from "./parse";
import type { UnmatchedReason } from "./types";

export interface PreviewGame {
  roundNumber: number;
  board: number | null;
  white: string | null;
  black: string | null;
  moveCount: number;
  resultTag: string | null;
  /** The pairing found: its board, game number and players; null while the arbiter has to decide. */
  pairing: { board: number; gameNo: number | null; white: string; black: string } | null;
  reason: UnmatchedReason | null;
  error: string | null;
}

/** In the order of the text; null when the tournament (or the round asked for) has nothing to match against. */
export async function previewBroadcastGames(
  tournamentId: string,
  input: { pgn: string; roundId: string | null; offset: number },
): Promise<PreviewGame[] | null> {
  const tournament = await db.tournament.findUniqueOrThrow({ where: { id: tournamentId }, select: BROADCAST_TOURNAMENT_SELECT });
  const games = parseMultiGamePgn(input.pgn);
  const rounds = await matchGamesToRounds(tournament, games, { roundId: input.roundId, mapping: { offset: input.offset } });
  if (rounds === null) return null;
  const rows = new Map<(typeof games)[number], PreviewGame>();
  for (const { roundNumber, results, candidates } of rounds) {
    for (const { game, pairingId, reason } of results) {
      const found = pairingId ? candidates.find((c) => c.id === pairingId) : undefined;
      rows.set(game, {
        roundNumber,
        board: game.venueBoard,
        white: game.whiteName,
        black: game.blackName,
        moveCount: game.moveCount,
        resultTag: game.resultTag,
        pairing: found ? { board: found.boardNumber, gameNo: found.gameNo ?? null, white: found.whiteName, black: found.blackName ?? "" } : null,
        reason,
        error: game.error,
      });
    }
  }
  return games.map((g) => rows.get(g)!);
}
