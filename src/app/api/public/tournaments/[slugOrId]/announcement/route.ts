import { NextResponse } from "next/server";
import { publishedAnnouncement } from "@/lib/announcement/store";
import { route } from "@/lib/api/route";
import { pdfResponse } from "@/lib/pdf/response";
import { resolvePublicTournamentForApi } from "@/lib/public/resolve-public-tournament";
import { getStorage } from "@/lib/storage";

/** GET: the published announcement; `?download=1` saves it instead of showing it. */
export const GET = route<{ slugOrId: string }>("GET /api/public/tournaments/[slugOrId]/announcement", { ns: "apiError" }, async (request, { slugOrId }) => {
  const tournament = await resolvePublicTournamentForApi(slugOrId);
  const row = tournament && (await publishedAnnouncement(tournament.id));
  const object = row && (await getStorage().get(row.storageKey!));
  if (!object) return new NextResponse(null, { status: 404 });
  const res = pdfResponse(new Uint8Array(object.body), row.fileName || "announcement.pdf");
  if (new URL(request.url).searchParams.get("download")) res.headers.set("Content-Disposition", res.headers.get("Content-Disposition")!.replace(/^inline/, "attachment"));
  return res;
});
