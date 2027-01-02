// What the broadcast routes answer, as the tab uses it.

import type { BoardPhase } from "@/lib/broadcast/phase";
import type { ResultSuggestion } from "@/lib/broadcast/suggestion";

export interface MatchTarget {
  /** As `linkIdOf` names it: `<pairing id>#<n>` for game n of an encounter. */
  id: string;
  kind: "pairing" | "boardPairing";
  label: string;
  /** As the projector names the board: "7", "2.3" in a team match. */
  boardKey?: string;
}

export interface SourceRow {
  id: string;
  kind: "PGN_URL" | "PGN_UPLOAD" | "LIVECHESS" | "LOCAL_FOLDER";
  status: "ACTIVE" | "PAUSED" | "ERROR";
  url: string | null;
  pollSeconds: number;
  suggestResults: boolean;
  lastPolledAt: string | null;
  lastError: string | null;
  /** Since when nothing has arrived from it. */
  interruptedAt: string | null;
  roundId: string | null;
}

export interface GameRow extends ResultSuggestion {
  id: string;
  sourceId: string | null;
  status: "LIVE" | "FINISHED" | "UNMATCHED";
  /** What the board is doing (src/lib/broadcast/phase.ts). */
  phase: BoardPhase;
  /** When the broadcast entered the result by itself; null: nobody, or by hand. */
  autoEnteredAt: string | null;
  moveCount: number;
  resultTag: string | null;
  venueBoard: number | null;
  lastError: string | null;
  roundId: string;
  roundNumber: number;
  pairingId: string | null;
  boardPairingId: string | null;
  gameNo: number;
  whiteName: string | null;
  blackName: string | null;
}
