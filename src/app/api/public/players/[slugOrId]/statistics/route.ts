import { NextResponse } from "next/server";
import { clubRowNotFound } from "@/lib/api/club-rating";
import { route } from "@/lib/api/route";
import { profileView } from "@/lib/profile/audience";
import { resolvePlayerProfile } from "@/lib/public/resolve-player-profile";
import { loadPlayerStats } from "@/lib/stats/player-load";

/** A profile's statistics and the games they rest on. A profile, or statistics, this visitor may not see: 404. */
export const GET = route<{ slugOrId: string }>("GET /api/public/players/[slugOrId]/statistics", { ns: "common" }, async (_request, { slugOrId }) => {
  const resolved = await resolvePlayerProfile(slugOrId);
  if (!resolved) return clubRowNotFound();
  const key = resolved.kind === "canonical" ? resolved.profile.profileKey : resolved.profileKey;
  const stats = await loadPlayerStats(key, await profileView(key));
  return stats ? NextResponse.json(stats, { headers: { "Cache-Control": "private, no-store" } }) : clubRowNotFound();
});
