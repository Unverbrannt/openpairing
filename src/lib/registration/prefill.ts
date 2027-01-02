import { db } from "@/lib/db";
import { loadPlayerDetails, withCurrentRatings } from "@/lib/player-details/store";
import { ON_REAL_TOURNAMENT } from "@/lib/test-copy";
import type { EntrantValues, RegistrationVisitor } from "./manage";

/**
 * The form filled in for the account itself: the details of its profile, else
 * its latest own entry in a tournament (players in its care left out), else
 * the name alone. The ratings are looked up again in the lists.
 */
export async function loadPrefill(userId: string, accountName: string, fideList: string | null): Promise<Pick<RegistrationVisitor, "prefill" | "profile" | "ratingStates">> {
  const profile = await loadPlayerDetails(userId);
  const { details, states } = await withCurrentRatings<Partial<EntrantValues>>(profile ?? (await lastEntry(userId)) ?? { name: accountName }, fideList);
  return { prefill: details, profile, ratingStates: states };
}

/** The account's latest own entry; null without one. */
export async function lastEntry(userId: string): Promise<Partial<EntrantValues> | null> {
  const rows = await db.player.findMany({
    where: { userId, ...ON_REAL_TOURNAMENT },
    orderBy: { createdAt: "desc" },
    take: 20,
    select: { name: true, title: true, ratingNational: true, ratingInternational: true, fideId: true, nationalId: true, birthDate: true, federation: true, sex: true, club: true, clubNumber: true, pkz: true, dwzIndex: true, registeredBy: true },
  });
  const own = rows.find((r) => {
    const relationship = (r.registeredBy as { registrantRelationship?: string } | null)?.registrantRelationship;
    return !relationship || relationship === "SELF";
  });
  if (!own) return null;
  const { registeredBy: _registeredBy, birthDate, ...player } = own;
  return Object.fromEntries(Object.entries({ ...player, birthDate: birthDate?.toISOString().slice(0, 10) }).filter(([, v]) => v != null));
}
