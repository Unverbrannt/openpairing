import { NextResponse } from "next/server";
import { route } from "@/lib/api/route";
import { visitorView } from "@/lib/broadcast/viewer";
import { resolvePublicTournament } from "@/lib/public/resolve-tournament";
import { loadTournamentStats } from "@/lib/stats/tournament-load";

/** A tournament's statistics and the games they rest on, as late as this visitor sees live boards. */
export const GET = route<{ slugOrId: string }>("GET /api/public/tournaments/[slugOrId]/statistics", { ns: "common" }, async (_request, { slugOrId }) => {
  const { id } = await resolvePublicTournament(slugOrId);
  return NextResponse.json(await loadTournamentStats(id, await visitorView(id), true), { headers: { "Cache-Control": "private, no-store" } });
});
