import { NextResponse } from "next/server";
import { requireProjector } from "@/lib/api/projector";
import { route } from "@/lib/api/route";
import { loadProjectorBrackets } from "@/lib/hall/load-projector-brackets";

/** The tournament's bracket, or one per group, for the projector: never delayed. */
export const GET = route<{ id: string }>("GET /api/projector/[id]/bracket", { ns: "common" }, async (request, { id }) => {
  await requireProjector(id, request);
  return NextResponse.json(await loadProjectorBrackets(id), { headers: { "Cache-Control": "no-store" } });
});
