import { NextResponse } from "next/server";
import { newProjectorKey } from "@/lib/api/projector";
import { authed, route } from "@/lib/api/route";
import { requireTournamentAccess } from "@/lib/auth-helpers";
import { db } from "@/lib/db";

/** A new secret link for the projector; the one before no longer opens it. */
export const POST = route<{ id: string }>("POST /api/tournaments/[id]/projector-link", { ns: "apiError" }, async (_request, { id }) => {
  authed(await requireTournamentAccess(id));
  const projectorKey = newProjectorKey();
  await db.tournament.update({ where: { id }, data: { projectorKey } });
  return NextResponse.json({ projectorKey }, { headers: { "Cache-Control": "no-store" } });
});
