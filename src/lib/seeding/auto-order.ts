/**
 * The starting numbers follow the list by themselves until round 1 is paired:
 * after every entry, withdrawal and changed rating, by rating, title and name
 * (docs/plans/profile-broadcast-statistics.md, step 2). `sortStartRankAuto`
 * is the switch: an order set by hand turns it off, sorting by rating turns
 * it on again.
 */
import { noteFideRatings } from "@/lib/rating-lists/note-fide";
import type { Prisma } from "@/generated/prisma/client";
import { isSeededByClubRating } from "@/lib/club-rating/seeding";
import { db } from "@/lib/db";
import { compareSortKeys, getSortKey, isSortedByRating, type RankedPlayerSortInput } from "@/lib/player-sorting";
import { lockTournamentPlayers } from "@/lib/rounds/lock";
import { isTeamTournament } from "@/lib/tournament-types";
import { ROUND_WRITE_TX } from "@/lib/tx-policy";

type Entrant = RankedPlayerSortInput & { id: string; active: boolean };
const ENTRANT_SELECT = { id: true, name: true, title: true, ratingNational: true, ratingInternational: true, startingRank: true, active: true } as const;
const PAIRED = { status: { not: "PENDING" } } as const;

/** In starting order, withdrawn players behind everybody who plays. */
export function startingOrder<P extends Omit<Entrant, "startingRank">>(players: readonly P[], sortingDisplay: string): P[] {
  const key = getSortKey(sortingDisplay);
  return [...players].sort((a, b) => Number(b.active) - Number(a.active) || compareSortKeys(key(a), key(b)) || (a.id < b.id ? -1 : 1));
}

/** The players whose number changes, with the new one. */
export function rankChanges(players: readonly Entrant[], sortingDisplay: string): { id: string; rank: number }[] {
  return startingOrder(players, sortingDisplay).flatMap((p, i) => (p.startingRank === i + 1 ? [] : [{ id: p.id, rank: i + 1 }]));
}

/** What an imported list means for the switch: an order of its own is kept. */
export const followsRating = (players: readonly RankedPlayerSortInput[], sortingDisplay: string): boolean => isSortedByRating([...players], sortingDisplay);

/** The order was set by hand; nothing sorts it again without being asked. */
export async function keepOrderByHand(tx: Pick<Prisma.TransactionClient, "tournament">, tournamentId: string, byHand = true): Promise<void> {
  await tx.tournament.updateMany({ where: { id: tournamentId, sortStartRankAuto: byHand }, data: { sortStartRankAuto: !byHand } });
}

/**
 * Notes the FIDE lists' numbers of the players and sorts the starting numbers
 * again where they follow the list. Called after
 * the commit of what changed the field; never fails its caller. Returns the
 * numbers it changed.
 */
export async function keepStartingOrder(tournamentId: string): Promise<Map<string, number>> {
  await noteFideRatings(tournamentId);
  try {
    const t = await db.tournament.findUnique({ where: { id: tournamentId }, select: { type: true, sortStartRankAuto: true, sortingDisplay: true, externalSource: true } });
    // Team tournaments are seeded by their teams; a mirrored file has its own numbers.
    if (!t?.sortStartRankAuto || t.externalSource || isTeamTournament(t.type)) return new Map();
    if ((await db.round.count({ where: { tournamentId, ...PAIRED } })) > 0) return new Map();
    const seen = await db.player.findMany({ where: { tournamentId }, select: ENTRANT_SELECT });
    if (rankChanges(seen, t.sortingDisplay).length === 0 || (await isSeededByClubRating(tournamentId, seen))) return new Map();
    return await db.$transaction(async (tx) => {
      // As a resort: every player first, then the verdicts again (rounds/lock.ts).
      await lockTournamentPlayers(tx, tournamentId);
      const now = await tx.tournament.findUnique({ where: { id: tournamentId }, select: { sortStartRankAuto: true, sortingDisplay: true } });
      if (!now?.sortStartRankAuto || (await tx.round.count({ where: { tournamentId, ...PAIRED } })) > 0) return new Map<string, number>();
      const changes = rankChanges(await tx.player.findMany({ where: { tournamentId }, select: ENTRANT_SELECT }), now.sortingDisplay);
      for (const c of changes) await tx.player.update({ where: { id: c.id }, data: { startingRank: c.rank } });
      return new Map(changes.map((c) => [c.id, c.rank]));
    }, ROUND_WRITE_TX);
  } catch (err) {
    console.error(`starting order of ${tournamentId} not updated:`, err);
    return new Map();
  }
}
