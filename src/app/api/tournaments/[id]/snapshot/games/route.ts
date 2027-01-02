import { visitorView } from "@/lib/broadcast/viewer";
import { NextResponse } from "next/server";
import { requireTournamentReadAccess } from "@/lib/auth-helpers";
import { authed, route } from "@/lib/api/route";
import { getBroadcastSnapshot } from "@/lib/broadcast/snapshots";

type Params = { id: string };

/** The games broadcast live, as the signed-in arbiter sees them. */
export const GET = route<Params>("GET /api/tournaments/[id]/snapshot/games", { ns: "common" }, async (_request, { id }) => {
  authed(await requireTournamentReadAccess(id));
  return NextResponse.json(await getBroadcastSnapshot(id, await visitorView(id)), { headers: { "Cache-Control": "no-store" } });
});
