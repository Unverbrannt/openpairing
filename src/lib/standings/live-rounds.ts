import type { GameResult } from "@/generated/prisma/client";
import { withoutWithheld } from "@/lib/broadcast/withheld";

/**
 * The rounds of a table "as it stands now": a round under way counts with the
 * results entered so far, and its byes count as soon as it is paired. A round
 * of a schedule (paired long before it is played) joins with its first
 * result. Results the public must not see yet (`withheld`) count as open.
 * Pure. docs/plans/profile-broadcast-statistics.md, step 2.
 */
export const LIVE_ROUND_STATUS = { not: "PENDING" } as const;

/** Who reads the table as it stands now: the games whose result is held back (none for the arbiter). */
export interface LiveScope {
  withheld: ReadonlySet<string>;
}
export const LIVE_NOW: LiveScope = { withheld: new Set() };

interface LivePairing {
  id?: string;
  whitePlayerId?: string;
  blackPlayerId: string | null;
  result: GameResult;
  encounterResults?: unknown;
}

const isOpen = (p: LivePairing) => p.blackPlayerId !== null && p.result === "NOT_PLAYED";

/** `openIds`: the players whose game of this round is still open — neither a game nor an unplayed round. */
export type LiveRound<R> = R & { openIds?: ReadonlySet<string> };

export function liveRounds<P extends LivePairing, R extends { status: string; pairings: readonly P[] }>(
  rounds: readonly R[],
  options: { scheduled?: (round: R) => boolean; withheld?: ReadonlySet<string> } = {},
): LiveRound<R>[] {
  const withheld = options.withheld ?? LIVE_NOW.withheld;
  return rounds.flatMap((round): LiveRound<R>[] => {
    const held = new Set<P>();
    const pairings = round.pairings.map((p) => {
      if (withheld.size === 0 || p.id === undefined) return p;
      const seen = withoutWithheld({ ...p, id: p.id }, withheld) as P;
      if (seen.result === "NOT_PLAYED" && p.result !== "NOT_PLAYED") held.add(seen);
      return seen;
    });
    // A game left NOT_PLAYED in a closed round is no open game.
    if (round.status === "COMPLETED" && held.size === 0) return [round];
    const open = round.status === "COMPLETED" ? [...held] : pairings.filter(isOpen);
    const shown = pairings.filter((p) => !open.includes(p));
    const counts = (options.scheduled?.(round) ?? true) ? shown.some((p) => p.blackPlayerId !== null) : shown.length > 0;
    if (!counts) return [];
    const openIds = new Set(open.flatMap((p) => [p.whitePlayerId, p.blackPlayerId]).filter((id): id is string => typeof id === "string"));
    return [{ ...round, pairings: shown, ...(openIds.size > 0 ? { openIds } : {}) }];
  });
}
