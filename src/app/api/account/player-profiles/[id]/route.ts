import { NextResponse } from "next/server";
import { getTranslations } from "next-intl/server";
import { parseBody, route } from "@/lib/api/route";
import { requireCookieSession } from "@/lib/api-token/session";
import { db } from "@/lib/db";
import { audienceSettingsSchema } from "@/lib/profile/audience";
import { PLAYER_STATS } from "@/lib/stats/player-keys";

/** Who sees the statistics, the games and the rest of one's own player profile. Only who claimed it may say so. */
export const PUT = route<{ id: string }>("PUT /api/account/player-profiles/[id]", { ns: "common" }, async (request, { id }) => {
  const session = await requireCookieSession();
  const t = await getTranslations("apiError");
  if (!session?.user?.id) return NextResponse.json({ error: t("unauthorized") }, { status: 401 });
  const body = await parseBody(request, audienceSettingsSchema, { ns: "apiError", key: "invalidRegistrationData" });
  const data = { ...body, favouriteStats: [...new Set(body.favouriteStats)].filter((k) => PLAYER_STATS.includes(k)) };
  const { count } = await db.playerProfile.updateMany({ where: { id, claimedByUserId: session.user.id }, data });
  return count === 0 ? NextResponse.json({ error: t("notFound") }, { status: 404 }) : NextResponse.json(data);
});
