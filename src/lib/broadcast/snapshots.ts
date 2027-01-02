// JSON-serializable broadcast snapshots, mirroring src/lib/kiosk/snapshots.ts.
// Consumed by the public polling endpoint (revision 304s), the kiosk
// `view=games` and the public games tab's live refresh.

import { createHash } from "node:crypto";

import { db } from "@/lib/db";
import { shownNames } from "./linked-players";
import { broadcastFollowsResults } from "./auto-results";
import { shownResult } from "./outcome";
import { readProjectorLive } from "@/lib/hall/projector-live";
import { boardPhase, isPublicBoard, type BoardPhase } from "./phase";
import { replayCached, trailOf } from "./replay";
import { gamesAsOf } from "./states";
import type { BroadcastView } from "./view";

export type BroadcastGameSnapshotStatus = "LIVE" | "FINISHED" | "UNMATCHED";

export interface BroadcastGameSnapshot {
  id: string;
  status: BroadcastGameSnapshotStatus;
  /** What its board is doing: `live`, `interrupted` or `finished`. */
  phase: BoardPhase;
  roundNumber: number;
  venueBoard: number | null;
  /** The board of the pairing the game belongs to; null while it has none. */
  board: number | null;
  /** Order of the team match the board is of. */
  match: number | null;
  /** The individual pairing. */
  pairingId: string | null;
  whiteName: string;
  blackName: string;
  currentFen: string;
  /** The last positions up to it, oldest first; empty once the game is over. */
  trail: string[];
  moveCount: number;
  /** The result once the game is over: the one entered, else the PGN's. */
  resultTag: string | null;
  whiteClockSec: number | null;
  blackClockSec: number | null;
  lastMoveAt: string | null;
  endedAt: string | null;
}

export interface BroadcastSnapshot {
  revision: number;
  tournamentName: string;
  games: BroadcastGameSnapshot[];
  /** The public sees the games this much later; 0 = at once. */
  delayMinutes: number;
  /** How long a live wall keeps a finished board. */
  lingerMinutes: number;
  /** This answer is not delayed although the public's is. */
  undelayed: boolean;
  updatedAt: string;
}

const PERSON = { select: { name: true, fideId: true } } as const;
const INCLUDE = {
  source: { select: { kind: true, status: true, interruptedAt: true } },
  round: { select: { roundNumber: true } },
  pairing: { include: { whitePlayer: PERSON, blackPlayer: PERSON } },
  boardPairing: { include: { teamPairing: { select: { matchNumber: true } }, whitePlayer: PERSON, blackPlayer: PERSON } },
} as const;

const loadGames = (tournamentId: string) =>
  db.broadcastGame.findMany({ where: { round: { tournamentId } }, orderBy: [{ round: { roundNumber: "asc" } }, { venueBoard: "asc" }], include: INCLUDE });

/** A number that changes with the games shown. */
const revisionOf = (games: readonly BroadcastGameSnapshot[], view: BroadcastView): number =>
  createHash("sha256").update(JSON.stringify([view.delayMinutes, games])).digest().readUInt32BE(0);

/** The games of the boards that are played on (phase.ts), as `view` allows: nothing newer than its cutoff is in the answer. */
export async function getBroadcastSnapshot(tournamentId: string, view: BroadcastView): Promise<BroadcastSnapshot> {
  let rows = await loadGames(tournamentId);
  // A result entered or taken back by a writer that does not know of the broadcast.
  const behind = rows.some((g) => {
    const row = g.pairing ?? g.boardPairing;
    return row !== null && row !== undefined && !g.pairing?.encounterResults && (row.result !== "NOT_PLAYED") !== (g.officialTag !== null);
  });
  if (behind) {
    await broadcastFollowsResults(tournamentId);
    rows = await loadGames(tournamentId);
  }
  const tournament = await db.tournament.findUniqueOrThrow({
    where: { id: tournamentId },
    select: { name: true, broadcastRevision: true, projectorLive: true },
  });
  const games = (await gamesAsOf(rows, view.cutoff)).filter(isPublicBoard).map((g): BroadcastGameSnapshot => ({
    id: g.id,
    status: g.status,
    phase: boardPhase(g),
    roundNumber: g.round.roundNumber,
    venueBoard: g.venueBoard,
    board: g.pairing?.boardNumber ?? g.boardPairing?.boardNumber ?? null,
    match: g.boardPairing?.teamPairing?.matchNumber ?? null,
    pairingId: g.pairingId,
    ...shownNames(g),
    currentFen: g.currentFen,
    trail: g.status === "LIVE" ? trailOf(replayCached(g.pgn)) : [],
    moveCount: g.moveCount,
    resultTag: shownResult(g),
    whiteClockSec: g.whiteClockSec,
    blackClockSec: g.blackClockSec,
    lastMoveAt: g.lastMoveAt?.toISOString() ?? null,
    endedAt: g.endedAt?.toISOString() ?? null,
  }));
  return {
    // Delayed, the counter would tell of moves not shown yet.
    revision: view.cutoff === null ? tournament.broadcastRevision : revisionOf(games, view),
    tournamentName: tournament.name,
    games,
    delayMinutes: view.delayMinutes,
    lingerMinutes: readProjectorLive(tournament.projectorLive).lingerMinutes,
    undelayed: view.undelayed,
    updatedAt: new Date().toISOString(),
  };
}
