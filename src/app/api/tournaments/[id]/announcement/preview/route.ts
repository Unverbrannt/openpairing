import { getLocale } from "next-intl/server";
import { buildAnnouncement } from "@/lib/announcement/store";
import { authed, pass, route } from "@/lib/api/route";
import { requireConfigPermission, requireTournamentAccess } from "@/lib/auth-helpers";
import { pdfResponse } from "@/lib/pdf/response";

/** GET: the announcement as it would be published now; stored nowhere. */
export const GET = route<{ id: string }>("GET /api/tournaments/[id]/announcement/preview", { ns: "apiError" }, async (_request, { id }) => {
  const { permission } = authed(await requireTournamentAccess(id));
  pass(await requireConfigPermission(permission));
  const { bytes, fileName } = await buildAnnouncement(id, await getLocale());
  return pdfResponse(bytes, fileName);
});
