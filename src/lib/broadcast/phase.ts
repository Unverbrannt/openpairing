// What a reported board is doing, and whether the public sees it. A source
// reports every board it knows; only the ones where a game is played are
// shown (docs/plans/profile-broadcast-statistics.md, step 1). Pure, client-safe.

import { shownBroadcastGame } from "./linked";

/** The tag our LiveChess reader says it with; taken out of the PGN again by parse.ts. */
export const BOARD_STATE_TAG = "OpenPairingBoard";
/** LOST: the board is not connected. OFF: its game is not running at the source. */
export const BOARD_STATES = ["LOST", "OFF"] as const;
export type BoardState = (typeof BOARD_STATES)[number];

export const boardStateOf = (value: string | null | undefined): BoardState | null => BOARD_STATES.find((s) => s === value) ?? null;

export type BoardPhase =
  /** No pairing has it. */
  | "unmatched"
  /** Linked and reported, no move yet. */
  | "waiting"
  /** Not running at the source. */
  | "off"
  | "live"
  /** Played, but nothing arrives any more: the last position stays. */
  | "interrupted"
  | "finished";

export interface PhaseFacts {
  status: "LIVE" | "FINISHED" | "UNMATCHED";
  moveCount: number;
  boardState?: string | null;
  source?: { kind: string; status: string; interruptedAt?: Date | string | null } | null;
}

/** For a `select` of BroadcastGame. */
export const PHASE_SELECT = { status: true, moveCount: true, boardState: true, source: { select: { kind: true, status: true, interruptedAt: true } } } as const;

/** Thinking long changes nothing here: silence of the players is not silence of the source. */
export function boardPhase(g: PhaseFacts): BoardPhase {
  if (g.status === "UNMATCHED") return "unmatched";
  if (g.status === "FINISHED") return "finished";
  // A game played in the app starts with its round and has no board to lose.
  if (g.source?.kind === "ONLINE") return "live";
  if (g.moveCount === 0) return "waiting";
  if (g.boardState === "OFF") return "off";
  const gone = g.boardState === "LOST" || (g.source != null && (g.source.interruptedAt != null || g.source.status === "PAUSED"));
  return gone ? "interrupted" : "live";
}

/** On the boards of the public: a game with moves that runs, was cut off, or is over. */
export function isPublicBoard(g: PhaseFacts): boolean {
  const phase = boardPhase(g);
  return phase === "live" || phase === "interrupted" || (phase === "finished" && (g.moveCount > 0 || g.source?.kind === "ONLINE"));
}

/** Marked "LIVE" beside a pairing. */
export const isLiveBoard = (g: PhaseFacts): boolean => boardPhase(g) === "live";

/**
 * The games a list beside the pairings names: the public boards, whose status
 * says LIVE only while the board really is.
 */
export const shownPhases = <G extends PhaseFacts>(games: readonly G[]): G[] =>
  games.filter(isPublicBoard).map((g) => (g.status === "LIVE" && !isLiveBoard(g) ? { ...g, status: "FINISHED" } : g));

/** The games with moves, as a filter: whether there is anything to show at all. */
export const PUBLIC_GAME_WHERE = { status: { not: "UNMATCHED" }, OR: [{ moveCount: { gt: 0 } }, { source: { kind: "ONLINE" } }] } as const;

/** Without an answer for this long a source counts as interrupted. */
export const interruptedAfterMs = (pollSeconds: number): number => Math.max(20_000, pollSeconds * 3_000);
/** How often a browser that reads boards says that it is there, while nothing changes. */
export const ALIVE_MS = 8_000;

/** For a `select` of BroadcastGame beside a pairing of the arbiter's views. */
export const PAIRING_GAME_SELECT = { id: true, ...PHASE_SELECT, autoEnteredAt: true } as const;
export interface PairingGame {
  id: string;
  /** LIVE only while the board really is. */
  status: string;
  /** The result was entered by the broadcast, not by hand. */
  autoEntered: boolean;
}
export const pairingGame = (g: PhaseFacts & { id: string; autoEnteredAt: Date | null }): PairingGame => ({
  id: g.id,
  status: g.status === "LIVE" && !isLiveBoard(g) ? "IDLE" : g.status,
  autoEntered: g.autoEnteredAt !== null,
});
/** The same for the one game a list shows of several (the games of an encounter). */
export function pairingGameOf(games: readonly (PhaseFacts & { id: string; autoEnteredAt: Date | null })[] | undefined): PairingGame | null {
  const marks = (games ?? []).map(pairingGame);
  const shown = shownBroadcastGame(marks);
  return shown && { ...shown, autoEntered: marks.some((g) => g.autoEntered) };
}
