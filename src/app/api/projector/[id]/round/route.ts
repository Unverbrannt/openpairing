import { NextResponse } from "next/server";
import { requireProjector } from "@/lib/api/projector";
import { route } from "@/lib/api/route";
import { LIVE_VIEW } from "@/lib/broadcast/view";
import { loadTournamentStats } from "@/lib/stats/tournament-load";

/** "The round in numbers" for the projector: the newest round with a result; null before the first. */
export const GET = route<{ id: string }>("GET /api/projector/[id]/round", { ns: "common" }, async (request, { id }) => {
  await requireProjector(id, request);
  const { rounds } = await loadTournamentStats(id, LIVE_VIEW);
  return NextResponse.json({ round: rounds[0] ?? null }, { headers: { "Cache-Control": "no-store" } });
});
