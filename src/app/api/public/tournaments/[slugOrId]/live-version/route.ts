import { NextResponse } from "next/server";
import { route } from "@/lib/api/route";
import { visitorView } from "@/lib/broadcast/viewer";
import { resolvePublicTournament } from "@/lib/public/resolve-tournament";
import { liveVersion } from "@/lib/standings/live-version";

type Params = { slugOrId: string };

/** What the open public pages ask: has anything they show changed? */
export const GET = route<Params>("GET /api/public/tournaments/[slugOrId]/live-version", { ns: "common" }, async (_request, { slugOrId }) => {
  const tournament = await resolvePublicTournament(slugOrId);
  return NextResponse.json({ version: await liveVersion(tournament.id, await visitorView(tournament.id)) }, { headers: { "Cache-Control": "no-store" } });
});
