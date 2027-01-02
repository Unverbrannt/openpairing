import { LIVE_VIEW } from "@/lib/broadcast/view";
import { NextResponse } from "next/server";
import { requireProjector } from "@/lib/api/projector";
import { route } from "@/lib/api/route";
import { getStandingsSnapshot } from "@/lib/kiosk/snapshots";

/** The table as it stands for the projector: the hall sees results without a delay. */
export const GET = route<{ id: string }>("GET /api/projector/[id]/standings", { ns: "common" }, async (request, { id }) => {
  await requireProjector(id, request);
  return NextResponse.json(await getStandingsSnapshot(id, undefined, undefined, LIVE_VIEW), { headers: { "Cache-Control": "no-store" } });
});
