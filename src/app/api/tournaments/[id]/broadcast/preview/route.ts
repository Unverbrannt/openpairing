import { NextResponse } from "next/server";
import { getTranslations } from "next-intl/server";
import { authed, parseBody, route } from "@/lib/api/route";
import { requireTournamentAccess } from "@/lib/auth-helpers";
import { previewBroadcastGames } from "@/lib/broadcast/preview";
import { broadcastPreviewSchema } from "@/lib/validations/broadcast";

/**
 * Where the games of a text would go, before a folder is broadcast: round,
 * board, players, moves and the pairing found. Writes nothing.
 */
export const POST = route<{ id: string }>("POST /api/tournaments/[id]/broadcast/preview", { ns: "apiError" }, async (request, { id }) => {
  authed(await requireTournamentAccess(id));
  const input = await parseBody(request, broadcastPreviewSchema, { ns: "apiError", key: "validationFailed" });
  const games = await previewBroadcastGames(id, input);
  if (games === null) {
    const tE = await getTranslations("apiError");
    return NextResponse.json({ error: tE("broadcastRoundNotFound") }, { status: 400 });
  }
  return NextResponse.json({ games });
});
