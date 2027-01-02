import { NextResponse } from "next/server";
import { requireProjector } from "@/lib/api/projector";
import { route } from "@/lib/api/route";
import { loadClock } from "@/lib/hall/clock-store";

/** The round clock for the projector, with the server's time. */
export const GET = route<{ id: string }>("GET /api/projector/[id]/clock", { ns: "common" }, async (request, { id }) => {
  await requireProjector(id, request);
  return NextResponse.json(await loadClock(id), { headers: { "Cache-Control": "no-store" } });
});
