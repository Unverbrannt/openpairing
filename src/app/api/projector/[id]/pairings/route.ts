import { NextResponse } from "next/server";
import { requireProjector } from "@/lib/api/projector";
import { route } from "@/lib/api/route";
import { LIVE_VIEW } from "@/lib/broadcast/view";
import { getPairingsSnapshot } from "@/lib/kiosk/snapshots";

/** The current round's pairings for the projector, with every result entered. */
export const GET = route<{ id: string }>("GET /api/projector/[id]/pairings", { ns: "common" }, async (request, { id }) => {
  await requireProjector(id, request);
  return NextResponse.json(await getPairingsSnapshot(id, undefined, { view: LIVE_VIEW }), { headers: { "Cache-Control": "no-store" } });
});
