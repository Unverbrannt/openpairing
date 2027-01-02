/**
 * What an entrant of a group has scored of what was possible there, for the
 * comparison between groups (`compare.ts`). Groups of different sizes play
 * different numbers of games, so a bye of a round robin is neither scored nor
 * possible; in a Swiss every round counts for everybody.
 */
import { db } from "@/lib/db";
import { withoutWithheld } from "@/lib/broadcast/withheld";
import type { LiveScope } from "@/lib/standings/live-rounds";
import { roundScoringOf } from "@/lib/follow-up/round-points";
import { teamMatchPoints, teamScoringRule } from "@/lib/team/bye-points";
import { isSystem, isTeamTournament } from "@/lib/tournament-types";
import type { Stage, Tournament } from "@/generated/prisma/client";

export async function loadRelativeScores(tournament: Tournament, stage: Pick<Stage, "id" | "index" | "pairingSystem">, live: LiveScope | null): Promise<Map<string, { points: number; possible: number }>> {
  const out = new Map<string, { points: number; possible: number }>();
  const add = (id: string, points: number, possible: number) => {
    const before = out.get(id) ?? { points: 0, possible: 0 };
    out.set(id, { points: before.points + points, possible: before.possible + possible });
  };
  const where = { tournamentId: tournament.id, status: live ? { not: "PENDING" as const } : ("COMPLETED" as const), OR: [{ stageId: stage.id }, ...(stage.index === 0 ? [{ stageId: null }] : [])] };
  if (isTeamTournament(tournament.type)) {
    const rule = teamScoringRule(tournament);
    const matches = await db.teamPairing.findMany({
      where: { round: where, awayTeamId: { not: null }, boardPairings: { some: {}, ...(live ? { none: { result: "NOT_PLAYED" } } : {}) } },
      select: { homeTeamId: true, awayTeamId: true, homeScore: true, awayScore: true, boardPairings: { select: { id: true } } },
    });
    const win = teamMatchPoints(rule, tournament.boardCount, 0);
    for (const m of matches) {
      if (m.boardPairings.some((b) => live?.withheld.has(b.id))) continue;
      add(m.homeTeamId, teamMatchPoints(rule, m.homeScore, m.awayScore), win);
      if (m.awayTeamId) add(m.awayTeamId, teamMatchPoints(rule, m.awayScore, m.homeScore), win);
    }
    return out;
  }
  const swiss = isSystem(stage.pairingSystem, "SWISS");
  const scoring = roundScoringOf(tournament);
  const rounds = await db.round.findMany({
    where,
    select: { roundNumber: true, pairingSystem: true, pairings: { select: { id: true, whitePlayerId: true, blackPlayerId: true, result: true, encounterResults: true } } },
  });
  for (const round of rounds) {
    for (const stored of round.pairings) {
      const p = live ? withoutWithheld(stored, live.withheld) : stored;
      if (p.blackPlayerId === null && !swiss) continue;
      if (p.result === "NOT_PLAYED" && live) continue;
      const most = scoring.most(round);
      add(p.whitePlayerId, scoring.points(round, p, true), most);
      if (p.blackPlayerId) add(p.blackPlayerId, scoring.points(round, p, false), most);
    }
  }
  return out;
}
