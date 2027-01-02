import { NextResponse } from "next/server";
import { authed, route } from "@/lib/api/route";
import { requireTournamentReadAccess } from "@/lib/auth-helpers";
import { LIVE_VIEW } from "@/lib/broadcast/view";
import { liveVersion } from "@/lib/standings/live-version";

type Params = { id: string };

/** What the open pages of a tournament ask: has anything they show changed? */
export const GET = route<Params>("GET /api/tournaments/[id]/live-version", { ns: "common" }, async (_request, { id }) => {
  authed(await requireTournamentReadAccess(id));
  return NextResponse.json({ version: await liveVersion(id, LIVE_VIEW) }, { headers: { "Cache-Control": "no-store" } });
});
