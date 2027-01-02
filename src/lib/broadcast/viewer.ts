// How late a visitor sees the live games. Everything that answers to the
// public reads its games through one of these views and `gamesAsOf`.

import { db } from "@/lib/db";
import { publicViewOf, type BroadcastView } from "./view";

/** What everybody may see. */
export const publicView = async (tournamentId: string): Promise<BroadcastView> =>
  publicViewOf(await db.tournament.findUnique({ where: { id: tournamentId }, select: { broadcastDelayMinutes: true } }));

/** What this visitor may see: who runs the tournament sees it at once, where that is set. */
export async function visitorView(tournamentId: string): Promise<BroadcastView> {
  const view = await publicView(tournamentId);
  if (view.cutoff === null) return view;
  const t = await db.tournament.findUnique({ where: { id: tournamentId }, select: { broadcastStaffLive: true } });
  if (!t?.broadcastStaffLive) return view;
  // Who is asking matters only here: a page without a delay does not read the session.
  const { getTournamentAccess } = await import("@/lib/tournament-access");
  return (await getTournamentAccess(tournamentId)) ? { ...view, cutoff: null, undelayed: true } : view;
}
