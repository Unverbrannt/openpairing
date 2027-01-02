// Whether a source still answers. Its games are shown as interrupted once it
// has not for a while, and as live again with its next answer.

import { db } from "@/lib/db";
import { interruptedAfterMs } from "./phase";

const bump = (tournamentId: string) => db.tournament.updateMany({ where: { id: tournamentId }, data: { broadcastRevision: { increment: 1 } } });

/** It answered, and nothing had changed. */
export async function sourceSeen(source: { id: string; tournamentId: string }): Promise<void> {
  const now = new Date();
  const back = await db.broadcastSource.updateMany({ where: { id: source.id, interruptedAt: { not: null } }, data: { interruptedAt: null } });
  await db.broadcastSource.updateMany({ where: { id: source.id }, data: { lastPolledAt: now, lastSeenAt: now, lastError: null } });
  if (back.count > 0) await bump(source.tournamentId);
}

/** Marks the sources that fell silent. */
export async function markInterrupted(now = new Date()): Promise<number> {
  const sources = await db.broadcastSource.findMany({
    where: { status: { in: ["ACTIVE", "ERROR"] }, kind: { in: ["PGN_URL", "LIVECHESS", "LOCAL_FOLDER"] }, interruptedAt: null, lastSeenAt: { not: null } },
    select: { id: true, tournamentId: true, pollSeconds: true, lastSeenAt: true },
  });
  let marked = 0;
  for (const s of sources) {
    if (now.getTime() - s.lastSeenAt!.getTime() < interruptedAfterMs(s.pollSeconds)) continue;
    const { count } = await db.broadcastSource.updateMany({ where: { id: s.id, interruptedAt: null, lastSeenAt: s.lastSeenAt }, data: { interruptedAt: now } });
    if (count > 0) {
      marked++;
      await bump(s.tournamentId);
    }
  }
  return marked;
}
