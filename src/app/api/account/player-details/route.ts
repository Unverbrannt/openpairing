import { NextResponse } from "next/server";
import { getTranslations } from "next-intl/server";
import { route, parseBody } from "@/lib/api/route";
import { requireCookieSession } from "@/lib/api-token/session";
import { playerDetailsSchema } from "@/lib/player-details/fields";
import { loadPlayerDetails, savePlayerDetails, withCurrentRatings } from "@/lib/player-details/store";

const PRIVATE = { headers: { "Cache-Control": "private, no-store" } };

async function accountId(): Promise<string | NextResponse> {
  const session = await requireCookieSession();
  if (session?.user?.id) return session.user.id;
  const t = await getTranslations("apiError");
  return NextResponse.json({ error: t("unauthorized") }, { status: 401 });
}

/** The account's own player details, the ratings as the lists say today. Nobody else can read them. */
export const GET = route("GET /api/account/player-details", { ns: "common" }, async () => {
  const id = await accountId();
  if (typeof id !== "string") return id;
  const saved = await loadPlayerDetails(id);
  if (!saved) return NextResponse.json({ details: null, states: { national: null, fide: null } }, PRIVATE);
  return NextResponse.json(await withCurrentRatings(saved, "FIDE_STANDARD"), PRIVATE);
});

/** Saves them. Registrations already made stay as they are. */
export const PUT = route("PUT /api/account/player-details", { ns: "common" }, async (request) => {
  const id = await accountId();
  if (typeof id !== "string") return id;
  const details = await parseBody(request, playerDetailsSchema, { ns: "apiError", key: "invalidRegistrationData" });
  await savePlayerDetails(id, details);
  return NextResponse.json(await withCurrentRatings(details, "FIDE_STANDARD"), PRIVATE);
});
