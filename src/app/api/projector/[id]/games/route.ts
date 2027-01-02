import { NextResponse } from "next/server";
import { z } from "zod";
import { requireProjector } from "@/lib/api/projector";
import { route, validate } from "@/lib/api/route";
import { getProjectorGames } from "@/lib/hall/projector-games";

const querySchema = z.object({ round: z.coerce.number().int().min(1) });

/** The live games of a round for the projector: never delayed. */
export const GET = route<{ id: string }>("GET /api/projector/[id]/games", { ns: "common" }, async (request, { id }) => {
  await requireProjector(id, request);
  const { round } = validate(querySchema, Object.fromEntries(new URL(request.url).searchParams), { ns: "apiError", key: "validationFailed" });
  return NextResponse.json(await getProjectorGames(id, round), { headers: { "Cache-Control": "no-store" } });
});
