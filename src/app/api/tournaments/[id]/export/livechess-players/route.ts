import { NextResponse } from "next/server";
import { getTranslations } from "next-intl/server";
import { authed, route } from "@/lib/api/route";
import { requireTournamentReadAccess } from "@/lib/auth-helpers";
import { loadPlayerList, playerListFileName, playerListPgn } from "@/lib/export/livechess-players";

/** Every player as a PGN for DGT LiveChess: a list, not the draw. Reads only. */
export const GET = route<{ id: string }>("GET /api/tournaments/[id]/export/livechess-players", { ns: "apiError" }, async (_request, { id }) => {
  authed(await requireTournamentReadAccess(id));
  const { event, players } = await loadPlayerList(id);
  if (players.length < 2) return NextResponse.json({ error: (await getTranslations("pgnExport"))("playersTooFew") }, { status: 404 });
  return new Response(playerListPgn(event, players), {
    headers: { "Content-Type": "application/x-chess-pgn; charset=utf-8", "Content-Disposition": `attachment; filename="${playerListFileName(event)}"`, "Cache-Control": "no-store" },
  });
});
