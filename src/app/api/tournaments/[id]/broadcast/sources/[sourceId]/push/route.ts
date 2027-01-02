import { NextResponse } from "next/server";
import { getTranslations } from "next-intl/server";
import { authed, parseBody, route } from "@/lib/api/route";
import { requireTournamentAccess } from "@/lib/auth-helpers";
import { ingestPgnText } from "@/lib/broadcast/ingest";
import { sourceSeen } from "@/lib/broadcast/seen";
import { db } from "@/lib/db";
import { broadcastPushSchema } from "@/lib/validations/broadcast";

/**
 * The changed games of a LOCAL_FOLDER source, or of a LiveChess on the arbiter's
 * computer, sent by the arbiter's browser.
 * `{ "alive": true }` only says that it still reads the boards.
 * Games not in the text stay as they are: a push holds only what changed. A
 * paused source answers 409 `SOURCE_PAUSED`, so a page left open elsewhere stops.
 */
export const POST = route<{ id: string; sourceId: string }>(
  "POST /api/tournaments/[id]/broadcast/sources/[sourceId]/push",
  { ns: "apiError" },
  async (request, { id, sourceId }) => {
    authed(await requireTournamentAccess(id));
    const tE = await getTranslations("apiError");
    const source = await db.broadcastSource.findFirst({
      where: { id: sourceId, tournamentId: id, kind: { in: ["LOCAL_FOLDER", "LIVECHESS"] } },
      select: { status: true },
    });
    if (!source) return NextResponse.json({ error: tE("broadcastSourceNotFound") }, { status: 404 });
    const body = await parseBody(request, broadcastPushSchema, { ns: "apiError", key: "validationFailed" });
    if (source.status === "PAUSED") {
      return NextResponse.json({ error: tE("broadcastSourcePaused"), code: "SOURCE_PAUSED" }, { status: 409 });
    }
    if ("alive" in body) {
      await sourceSeen({ id: sourceId, tournamentId: id });
      return NextResponse.json({ alive: true });
    }
    return NextResponse.json(await ingestPgnText(sourceId, body.pgn));
  },
);
