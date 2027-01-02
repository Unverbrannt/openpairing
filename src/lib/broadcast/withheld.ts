// Results entered already whose games the public still sees being played: they
// are shown with the game's end, once the delay is over.

import type { GameResult } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { parseEncounterResults } from "@/lib/encounter/games";
import { calculateTeamMatchScore, type BoardSideInput } from "@/lib/pairing/team-score";
import { linkIdOf, linkOfRow } from "./linked";
import { gamesAsOf } from "./states";
import type { BroadcastView } from "./view";

/** The games (`linkIdOf`) whose result is held back; none without a delay. */
export async function withheldResults(view: BroadcastView, where: { tournamentId: string; roundIds?: readonly string[] }): Promise<ReadonlySet<string>> {
  if (view.cutoff === null) return new Set();
  const games = await db.broadcastGame.findMany({
    where: { round: { tournamentId: where.tournamentId }, ...(where.roundIds ? { roundId: { in: [...where.roundIds] } } : {}), OR: [{ pairingId: { not: null } }, { boardPairingId: { not: null } }] },
    select: { id: true, stateAt: true, officialTag: true, pairingId: true, boardPairingId: true, gameNo: true },
  });
  const then = new Map((await gamesAsOf(games, view.cutoff)).map((g) => [g.id, g]));
  // Without a stored result of its own the row was not told yet: held back as well.
  return new Set(games.filter((g) => (then.get(g.id)?.officialTag ?? null) === null).map((g) => linkOfRow(g)!));
}

/** The pairing without the results held back. */
export function withoutWithheld<P extends { id: string; result: GameResult; encounterResults?: unknown }>(pairing: P, withheld: ReadonlySet<string>): P {
  if (withheld.size === 0) return pairing;
  const games = parseEncounterResults(pairing.encounterResults);
  if (!games) return withheld.has(pairing.id) ? { ...pairing, result: "NOT_PLAYED" } : pairing;
  if (!games.some((r, i) => r !== "NOT_PLAYED" && withheld.has(linkIdOf(pairing.id, i + 1)))) return pairing;
  const stored = pairing.encounterResults;
  // The entries keep their shape (a result, or one with its format).
  const entries = Array.isArray(stored) ? stored.map((e, i) => (!withheld.has(linkIdOf(pairing.id, i + 1)) ? e : typeof e === "string" ? "NOT_PLAYED" : { ...e, r: "NOT_PLAYED" })) : null;
  return { ...pairing, result: "NOT_PLAYED", encounterResults: entries };
}

/** The team match without the board results held back, and without their points. */
export function withoutWithheldBoards<B extends BoardSideInput & { id: string; result: GameResult; officialResult?: GameResult | null }, M extends { homeScore: number; awayScore: number; boardPairings: B[] }>(match: M, withheld: ReadonlySet<string>): M {
  const held = match.boardPairings.filter((b) => withheld.has(b.id) && b.result !== "NOT_PLAYED");
  if (held.length === 0) return match;
  const points = calculateTeamMatchScore(held, new Set());
  return {
    ...match,
    homeScore: match.homeScore - points.homeScore,
    awayScore: match.awayScore - points.awayScore,
    boardPairings: match.boardPairings.map((b) => (held.includes(b) ? { ...b, result: "NOT_PLAYED" as const, ...("officialResult" in b ? { officialResult: null } : {}) } : b)),
  };
}
