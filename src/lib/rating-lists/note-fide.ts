/**
 * Keeps what the FIDE lists say about a tournament's players
 * (`Player.fideRatings`): every list's number for the columns of a tournament
 * in several formats, and which list the number in use is from.
 */
import { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { FIDE_LISTS, listOfRating, pickFideRating, readFideRatings, type FideRatings } from "./used-rating";

async function currentFideLists() {
  const newest = await Promise.all(
    FIDE_LISTS.map((type) => db.ratingList.findFirst({ where: { type, playerCount: { gt: 0 } }, orderBy: { importedAt: "desc" }, select: { id: true, importedAt: true, validityPeriod: true } })),
  );
  return newest.flatMap((l, i) => (l ? [{ id: l.id, list: FIDE_LISTS[i], asOf: l.validityPeriod ?? l.importedAt.toISOString().slice(0, 10) }] : []));
}

/** What the current lists say, by FIDE ID, and the state of each list. */
export async function fideListsOf(fideIds: readonly string[]): Promise<{ ratings: Map<string, FideRatings["ratings"]>; asOf: Partial<Record<(typeof FIDE_LISTS)[number], string>> }> {
  const ratings = new Map<string, FideRatings["ratings"]>();
  const current = fideIds.length > 0 ? await currentFideLists() : [];
  if (current.length === 0) return { ratings, asOf: {} };
  const entries = await db.ratingListEntry.findMany({
    where: { ratingListId: { in: current.map((l) => l.id) }, fideId: { in: [...new Set(fideIds)] }, rating: { gt: 0 } },
    select: { ratingListId: true, fideId: true, rating: true },
  });
  const lists = new Map(current.map((l) => [l.id, l.list]));
  for (const e of entries) if (e.fideId) ratings.set(e.fideId, { ...ratings.get(e.fideId), [lists.get(e.ratingListId)!]: e.rating });
  return { ratings, asOf: Object.fromEntries(current.map((l) => [l.list, l.asOf])) };
}

export const fideRatingsOf = async (fideIds: readonly string[]) => (await fideListsOf(fideIds)).ratings;

const same = (a: FideRatings | null, b: FideRatings | null): boolean =>
  a?.fideId === b?.fideId && a?.used === b?.used && FIDE_LISTS.every((l) => a?.ratings[l] === b?.ratings[l]);

/**
 * Called after the commit of what changed the field. `changedFrom`: the
 * tournament asked another list before; numbers taken from the lists follow
 * the new one, numbers typed in stay. Never fails its caller.
 */
export async function noteFideRatings(tournamentId: string, changedFrom?: string | null): Promise<void> {
  try {
    const tournament = await db.tournament.findUnique({ where: { id: tournamentId }, select: { fideRatingType: true } });
    const players = await db.player.findMany({ where: { tournamentId }, select: { id: true, fideId: true, ratingInternational: true, fideRatings: true } });
    const known = await fideRatingsOf(players.flatMap((p) => p.fideId ?? []));
    for (const p of players) {
      const before = readFideRatings(p.fideRatings);
      const ratings = p.fideId ? known.get(p.fideId) : undefined;
      // No list knows them (or none is there): an older note of the same person stays.
      if (!ratings && before?.fideId === p.fideId) continue;
      let rating = p.ratingInternational;
      if (ratings && changedFrom !== undefined) {
        const taken = before?.used ?? listOfRating(ratings, rating, changedFrom);
        const next = pickFideRating(ratings, tournament?.fideRatingType);
        if (next && (taken !== null || rating === 0)) rating = next.value;
      }
      const note = ratings ? { fideId: p.fideId!, used: listOfRating(ratings, rating, tournament?.fideRatingType), ratings } : null;
      if (same(before, note) && rating === p.ratingInternational) continue;
      await db.player.updateMany({
        where: { id: p.id, ratingInternational: p.ratingInternational },
        data: { fideRatings: note ? { ...note } : Prisma.DbNull, ...(rating === p.ratingInternational ? {} : { ratingInternational: rating }) },
      });
    }
  } catch (err) {
    console.error(`FIDE ratings of ${tournamentId} not noted:`, err);
  }
}
