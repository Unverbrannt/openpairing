import { db } from "@/lib/db";
import { pickFideRating } from "@/lib/rating-lists/used-rating";
import { fideListsOf } from "@/lib/rating-lists/note-fide";
import { readPlayerDetails, type PlayerDetails, type RatingStates } from "./fields";

/** Null: nothing saved yet. */
export async function loadPlayerDetails(userId: string): Promise<PlayerDetails | null> {
  const user = await db.user.findUnique({ where: { id: userId }, select: { playerDetails: true } });
  return readPlayerDetails(user?.playerDetails);
}

export async function savePlayerDetails(userId: string, details: PlayerDetails): Promise<void> {
  await db.user.update({ where: { id: userId }, data: { playerDetails: JSON.parse(JSON.stringify(details)) }, select: { id: true } });
}

const day = (d: Date) => d.toISOString().slice(0, 10);

/** The person in the current DWZ list: by the DSB number, else the FIDE ID; the active club first. */
async function dwzEntry(p: Partial<PlayerDetails>) {
  const keys = [p.nationalId ? { nationalId: p.nationalId } : null, p.pkz ? { pkz: p.pkz } : null, p.fideId ? { fideId: p.fideId } : null].filter((k) => k !== null);
  if (keys.length === 0) return null;
  const list = await db.ratingList.findFirst({ where: { type: "DWZ", playerCount: { gt: 0 } }, orderBy: [{ importedAt: "desc" }, { id: "desc" }], select: { id: true, importedAt: true, validityPeriod: true } });
  if (!list) return null;
  for (const key of keys) {
    const entry = await db.ratingListEntry.findFirst({ where: { ratingListId: list.id, ...key }, orderBy: { membershipActive: { sort: "desc", nulls: "last" } }, select: { rating: true, dwzIndex: true } });
    if (entry) return { ...entry, asOf: list.validityPeriod ?? day(list.importedAt) };
  }
  return null;
}

/**
 * The details with the ratings the lists say today, and how old those lists
 * are. A list that is missing or does not answer: the stored number stays.
 * `fideList`: the tournament's list, by its replacement order.
 */
export async function withCurrentRatings<P extends Partial<PlayerDetails>>(details: P, fideList: string | null): Promise<{ details: P; states: RatingStates }> {
  const quiet = (err: unknown) => {
    console.error("[player-details] rating lists not read:", err);
    return null;
  };
  const [dwz, fide] = await Promise.all([dwzEntry(details).catch(quiet), details.fideId ? fideListsOf([details.fideId]).catch(quiet) : null]);
  const known = (details.fideId && fide?.ratings.get(details.fideId)) || null;
  const picked = known && pickFideRating(known, fideList);
  const asOf = picked && fide?.asOf[picked.from];
  return {
    details: {
      ...details,
      ...(dwz && dwz.rating > 0 ? { ratingNational: dwz.rating, ...(dwz.dwzIndex ? { dwzIndex: dwz.dwzIndex } : {}) } : {}),
      ...(picked ? { ratingInternational: picked.value } : {}),
    },
    states: {
      national: dwz && dwz.rating > 0 ? { list: "DWZ", asOf: dwz.asOf } : null,
      fide: picked && asOf ? { list: picked.from, asOf } : null,
    },
  };
}
