import { NextResponse } from "next/server";
import { requireProjector } from "@/lib/api/projector";
import { parseBody, route } from "@/lib/api/route";
import { db } from "@/lib/db";
import { projectorLiveSchema } from "@/lib/hall/projector-live";

/** What the live boards of every projector of the tournament show; also from the projector itself. */
export const PUT = route<{ id: string }>("PUT /api/projector/[id]/settings", { ns: "common" }, async (request, { id }) => {
  await requireProjector(id, request);
  const live = await parseBody(request, projectorLiveSchema, { ns: "apiError", key: "validationFailed" });
  await db.tournament.update({ where: { id }, data: { projectorLive: JSON.stringify(live) } });
  return NextResponse.json(live);
});
