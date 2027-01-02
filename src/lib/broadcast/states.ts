// What a broadcast game was before: every writer keeps the state it replaces,
// so a delayed viewer is shown the game as it stood at that moment — moves,
// clocks, takebacks and the end alike (docs/plans/broadcast-delay-results-projector.md).

import type { BroadcastGame, Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { BROADCAST_DELAY_MAX } from "./view";

type Tx = Prisma.TransactionClient;

/** Longer than any delay, so the state a viewer needs is never deleted under it. */
const KEEP_MS = (BROADCAST_DELAY_MAX + 10) * 60_000;

const STATE_COLUMNS = ["status", "pgn", "currentFen", "moveCount", "whiteClockSec", "blackClockSec", "resultTag", "officialTag", "boardState", "lastMoveAt", "endedAt"] as const;
type StateColumn = (typeof STATE_COLUMNS)[number];
export type StoredGame = Pick<BroadcastGame, "id" | "stateAt" | StateColumn>;

const stateOf = (row: StoredGame) => Object.fromEntries(STATE_COLUMNS.map((c) => [c, row[c]])) as Pick<BroadcastGame, StateColumn>;

/** Keeps the state `rows` have had until `now`; the caller then writes the new one with `stateAt: now`. */
export async function keepStates(tx: Tx, rows: readonly StoredGame[], now: Date): Promise<void> {
  const past = rows.filter((r) => r.stateAt.getTime() < now.getTime());
  if (past.length === 0) return;
  await tx.broadcastGameState.createMany({ data: past.map((r) => ({ gameId: r.id, validFrom: r.stateAt, validUntil: now, ...stateOf(r) })) });
  await tx.broadcastGameState.deleteMany({ where: { gameId: { in: past.map((r) => r.id) }, validUntil: { lt: new Date(now.getTime() - KEEP_MS) } } });
}

/**
 * The games as they stood at `cutoff`; one not known yet then is left out.
 * null = as they are. Only the columns a row was read with are replaced.
 */
export async function gamesAsOf<G extends { id: string; stateAt: Date }>(rows: G[], cutoff: Date | null): Promise<G[]> {
  if (cutoff === null) return rows;
  const changed = rows.filter((r) => r.stateAt > cutoff).map((r) => r.id);
  if (changed.length === 0) return rows;
  const states = await db.broadcastGameState.findMany({ where: { gameId: { in: changed }, validFrom: { lte: cutoff }, validUntil: { gt: cutoff } } });
  const byGame = new Map(states.map((s) => [s.gameId, s]));
  return rows.flatMap((row) => {
    if (row.stateAt <= cutoff) return [row];
    const then = byGame.get(row.id);
    if (!then) return [];
    return [{ ...row, ...Object.fromEntries(STATE_COLUMNS.filter((c) => c in row).map((c) => [c, then[c]])), stateAt: then.validFrom }];
  });
}
