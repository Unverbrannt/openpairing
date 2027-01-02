import { withoutWithheldBoards } from "@/lib/broadcast/withheld";
import type { GameResult, RoundStatus } from "@/generated/prisma/client";

/** What a team round is read with besides its own columns, for `liveTeamRounds`. */
export const LIVE_BOARD_SELECT = { id: true, boardNumber: true, result: true, blackPlayerId: true, whiteIsHome: true, officialResult: true } as const;

/**
 * Team rounds without the board results the public must not see yet; a round
 * that holds one is under way again. Pure. The twin of `liveRounds`; the
 * boards are read with `LIVE_BOARD_SELECT` (or more).
 */
export function liveTeamRounds<R extends { status: RoundStatus; teamPairings: { homeScore: number; awayScore: number; boardPairings: { id?: string; result: GameResult }[] }[] }>(
  rounds: readonly R[],
  withheld: ReadonlySet<string>,
): R[] {
  if (withheld.size === 0) return [...rounds];
  return rounds.map((round) => {
    let held = false;
    const teamPairings = round.teamPairings.map((tp) => {
      const seen = withoutWithheldBoards(tp as unknown as Parameters<typeof withoutWithheldBoards>[0], withheld);
      if (seen === (tp as unknown)) return tp;
      held = true;
      return seen as unknown as typeof tp;
    });
    return held ? { ...round, status: "IN_PROGRESS" as const, teamPairings } : round;
  });
}
