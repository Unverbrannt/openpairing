import { NextResponse } from "next/server";
import { authed, parseBody, route } from "@/lib/api/route";
import { requireTournamentAccess } from "@/lib/auth-helpers";
import { settleRecognised } from "@/lib/broadcast/auto-results";
import { db } from "@/lib/db";
import { readProjectorLive } from "@/lib/hall/projector-live";
import { broadcastSettingsSchema } from "@/lib/validations/broadcast";

const SETTINGS = { broadcastDelayMinutes: true, broadcastStaffLive: true, broadcastAutoResults: true } as const;

/** The broadcast's settings, with the projector's link and live boards. */
export const GET = route<{ id: string }>("GET /api/tournaments/[id]/broadcast/settings", { ns: "apiError" }, async (_request, { id }) => {
  authed(await requireTournamentAccess(id));
  const { projectorLive, ...settings } = await db.tournament.findUniqueOrThrow({ where: { id }, select: { ...SETTINGS, projectorKey: true, projectorLive: true } });
  return NextResponse.json({ ...settings, projectorLive: readProjectorLive(projectorLive) }, { headers: { "Cache-Control": "no-store" } });
});

export const PATCH = route<{ id: string }>("PATCH /api/tournaments/[id]/broadcast/settings", { ns: "apiError" }, async (request, { id }) => {
  authed(await requireTournamentAccess(id));
  const data = await parseBody(request, broadcastSettingsSchema, { ns: "apiError", key: "validationFailed" });
  // The open pages read again: what they may show has changed.
  const settings = await db.tournament.update({ where: { id }, data: { ...data, broadcastRevision: { increment: 1 } }, select: SETTINGS });
  if (data.broadcastAutoResults) await settleRecognised(id);
  return NextResponse.json(settings);
});
