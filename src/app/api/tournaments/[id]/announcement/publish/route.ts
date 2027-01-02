import { NextResponse } from "next/server";
import { getLocale } from "next-intl/server";
import { announcementState, publishAnnouncement } from "@/lib/announcement/store";
import { authed, pass, route } from "@/lib/api/route";
import { userActor } from "@/lib/audit/actor";
import { logAudit } from "@/lib/audit/log";
import { requireConfigPermission, requireTournamentAccess } from "@/lib/auth-helpers";

/** POST: makes the announcement from the tournament's data and puts it on the tournament page. */
export const POST = route<{ id: string }>("POST /api/tournaments/[id]/announcement/publish", { ns: "apiError" }, async (_request, { id }) => {
  const { permission, session } = authed(await requireTournamentAccess(id));
  pass(await requireConfigPermission(permission));
  const locale = await getLocale();
  await publishAnnouncement(id, locale);
  await logAudit({ tournamentId: id, actor: userActor(session), type: "TOURNAMENT_SETTINGS_UPDATED", entity: { type: "Tournament", id }, meta: { announcement: "publish" } });
  return NextResponse.json(await announcementState(id, locale));
});
