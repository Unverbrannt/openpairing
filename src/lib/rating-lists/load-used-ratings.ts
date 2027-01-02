import { formatsOf } from "./formats-of";
import { cache } from "react";
import { db } from "@/lib/db";
import { usedRatings, type UsedRatings } from "./used-rating";

/** The ratings a tournament's tables show, with what they are called. Once per request. */
export const loadUsedRatings = cache(async (tournamentId: string): Promise<UsedRatings> => {
  const [tournament, players] = await Promise.all([
    db.tournament.findUnique({ where: { id: tournamentId }, select: { sortingDisplay: true, fideRatingType: true, type: true, matchSections: true, roundPhases: true } }),
    db.player.findMany({
      where: { tournamentId },
      orderBy: { startingRank: "asc" },
      select: { id: true, name: true, ratingNational: true, ratingInternational: true, ratingNationalAtStart: true, ratingInternationalAtStart: true, fideRatings: true },
    }),
  ]);
  return usedRatings(players, { sortingDisplay: tournament?.sortingDisplay ?? "NAT_THEN_INT_RATING", fideRatingType: tournament?.fideRatingType ?? null, formats: formatsOf(tournament) });
});
