// The brackets the projector shows: the tournament's own, or one per group of
// a WAM whose groups play a knockout. Undelayed; only behind `requireProjector`.

import { LIVE_VIEW } from "@/lib/broadcast/view";
import { db } from "@/lib/db";
import { loadPublicBracket } from "@/lib/knockout/load-public-bracket";
import { anonymousBracket, type BracketView } from "@/lib/knockout/match-view";
import { isKnockoutSystem } from "@/lib/tournament-types";
import { isGroupKnockout } from "@/lib/wam/game-form";
import { loadGroupTrees } from "@/lib/wam/load-group-trees";

export interface ProjectorBrackets {
  /** `group`: the group's label; null = the tournament's one bracket. */
  brackets: { group: string | null; bracket: BracketView }[];
}

async function bracketKind(tournamentId: string): Promise<"own" | "groups" | null> {
  const t = await db.tournament.findUniqueOrThrow({ where: { id: tournamentId }, select: { type: true, wamGameForm: true, stages: { select: { pairingSystem: true } } } });
  if ([t.type, ...t.stages.map((s) => s.pairingSystem)].some((system) => isKnockoutSystem(system))) return "own";
  return isGroupKnockout(t) ? "groups" : null;
}

export const hasProjectorBracket = async (tournamentId: string) => (await bracketKind(tournamentId)) !== null;

export async function loadProjectorBrackets(tournamentId: string): Promise<ProjectorBrackets> {
  const kind = await bracketKind(tournamentId);
  if (kind === null) return { brackets: [] };
  if (kind === "groups") return { brackets: (await loadGroupTrees(tournamentId, LIVE_VIEW)).trees.map((t) => ({ group: t.label, bracket: anonymousBracket(t.bracket) })) };
  const { bracket } = await loadPublicBracket(tournamentId, undefined, LIVE_VIEW);
  return { brackets: [{ group: null, bracket: anonymousBracket(bracket) }] };
}
