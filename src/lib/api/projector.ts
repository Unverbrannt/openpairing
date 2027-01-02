// Who may see what the projector shows, undelayed: whoever has its secret link,
// or is signed in and may open the tournament.

import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { db } from "@/lib/db";
import { requireTournamentReadAccess } from "@/lib/auth-helpers";
import { authed } from "./route";

const digest = (text: string) => createHash("sha256").update(text).digest();

/** Whether `key` is the tournament's own projector key. */
export async function projectorKeyFits(tournamentId: string, key: string | null | undefined): Promise<boolean> {
  if (!key) return false;
  const stored = await db.tournament.findUnique({ where: { id: tournamentId }, select: { projectorKey: true } });
  return stored?.projectorKey ? timingSafeEqual(digest(stored.projectorKey), digest(key)) : false;
}

/** The guard of the projector's routes (`?key=`). */
export async function requireProjector(tournamentId: string, request: Request): Promise<void> {
  if (await projectorKeyFits(tournamentId, new URL(request.url).searchParams.get("key"))) return;
  authed(await requireTournamentReadAccess(tournamentId));
}

export const newProjectorKey = (): string => randomBytes(24).toString("base64url");
