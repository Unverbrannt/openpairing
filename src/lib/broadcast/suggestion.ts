// The result a broadcast game ends with, as the arbiter may enter it: shown
// beside the official one and entered only on a click, for every kind of game
// (pairing, team board, single game of an encounter). Pure.

import type { GameResult } from "@/generated/prisma/client";
import { parseEncounterResults } from "@/lib/encounter/games";
import { isPairedColour } from "@/lib/encounter/single-games";
import { mirrorResultForColorSwap } from "@/lib/pairing/color-swap";
import { isReversed } from "./linked-players";
import { GAME_RESULT_OF_TAG, tagOfResult, type DecidedTag } from "./result-tag";

interface Person {
  name: string;
  fideId: string | null;
}

export interface SuggestionInput {
  pgn: string;
  resultTag: string | null;
  gameNo: number;
  pairing: { id: string; result: GameResult; encounterResults: unknown; whitePlayer: Person; blackPlayer: Person | null } | null;
  boardPairing: { id: string; result: GameResult; whitePlayer: Person; blackPlayer: Person | null } | null;
  /** The pairing is an encounter of several games. */
  encounter: boolean;
}

/** The entry as the result routes take it (`PATCH …/rounds/[n]`). */
export type ResultEntry = { results: [{ pairingId: string; game?: number; result: GameResult }] } | { boardResults: [{ boardPairingId: string; result: GameResult }] };

export interface ResultSuggestion {
  /** The official result seen from the PGN's White; "other" = one PGN has no tag for; null = none entered. */
  official: DecidedTag | "other" | null;
  /** What to send to enter the PGN's result; null when there is nothing to enter. */
  entry: ResultEntry | null;
  /** The linked pairing has the colours the other way round. */
  coloursReversed: boolean;
}

export function resultSuggestion(input: SuggestionInput): ResultSuggestion {
  const row = input.pairing ?? input.boardPairing;
  if (!row?.blackPlayer) return { official: null, entry: null, coloursReversed: false };
  const game = input.pairing && input.encounter ? input.gameNo : undefined;
  // Encounter results are stored from the side of the player paired White.
  const paired = game === undefined || isPairedColour(game);
  const asPlayed = paired ? row : { whitePlayer: row.blackPlayer, blackPlayer: row.whitePlayer };
  const coloursReversed = isReversed(input.pgn, asPlayed);
  const mirrored = paired === coloursReversed;
  const turn = (result: GameResult) => (mirrored ? mirrorResultForColorSwap(result) : result);

  const stored = game === undefined ? row.result : (parseEncounterResults(input.pairing!.encounterResults)?.[game - 1] ?? "NOT_PLAYED");
  if (stored !== "NOT_PLAYED") return { official: tagOfResult(turn(stored)) ?? "other", entry: null, coloursReversed };
  const claimed = input.resultTag ? GAME_RESULT_OF_TAG[input.resultTag] : undefined;
  if (!claimed) return { official: null, entry: null, coloursReversed };
  const result = turn(claimed);
  return {
    official: null,
    entry: input.pairing
      ? { results: [{ pairingId: row.id, ...(game === undefined ? {} : { game }), result }] }
      : { boardResults: [{ boardPairingId: row.id, result }] },
    coloursReversed,
  };
}
