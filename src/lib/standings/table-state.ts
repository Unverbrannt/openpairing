/**
 * Where a table stands right now (docs/plans/profile-broadcast-statistics.md,
 * step 2): after a finished round, or in the middle of one. Every table
 * surface (arbiter, public, projector, kiosk) asks here which rounds it may
 * show and passes `at(round).live` on inside the `StandingsScope`, so all of
 * them show the same table. The pairing of a round never reads this: it
 * counts the real results.
 */
import { db } from "@/lib/db";
import type { BroadcastView } from "@/lib/broadcast/view";
import { withheldResults } from "@/lib/broadcast/withheld";
import { loadCompletedRounds } from "@/lib/stages/completed-rounds";
import { isScheduledLoadedRound, SCHEDULED_ROUND_SELECT } from "@/lib/tiebreak/withdrawal-cutoffs";
import { isBracketSystem, type SystemInput } from "@/lib/tournament-types";
import type { StandingsScope } from "@/lib/tiebreak/types";
import { liveRounds, type LiveScope } from "./live-rounds";

/** A round under way: how many of its games are over. */
export interface OpenRound {
  round: number;
  done: number;
  total: number;
}

export interface TableAt {
  round: number;
  /** For the calculators (`StandingsScope.live`); undefined = a finished table. */
  live: LiveScope | undefined;
  open: OpenRound | null;
  /** The finished round the changes of place are measured against; null = none. */
  before: number | null;
}

export interface TableState {
  /** The rounds a table can be shown after, ascending; the last one may be under way. */
  rounds: { roundNumber: number }[];
  /** The table after `round` (default: the newest); null = nothing to show yet. */
  at: (round?: number) => TableAt | null;
}

/** Pure: the state from the finished rounds and those under way, both ascending. */
export function tableStateOf(completed: readonly number[], open: readonly OpenRound[], live: LiveScope): TableState {
  const numbers = [...new Set([...completed, ...open.map((o) => o.round)])].sort((a, b) => a - b);
  return {
    rounds: numbers.map((roundNumber) => ({ roundNumber })),
    at: (asked) => {
      const round = asked ?? numbers.at(-1);
      if (round === undefined) return null;
      const under = open.filter((o) => o.round <= round);
      // Measured against the last table without an open game.
      const from = under.length > 0 ? under[0].round : round;
      return {
        round,
        live: under.length > 0 ? live : undefined,
        open: under.at(-1) ?? null,
        before: completed.filter((n) => n < from).at(-1) ?? null,
      };
    },
  };
}

/** `scope` with the live results where the table needs them (unchanged, also undefined, where it does not). */
export function scopeAt<S extends StandingsScope | undefined>(scope: S, at: Pick<TableAt, "live"> | null): S | StandingsScope {
  return at?.live ? { ...scope, live: at.live } : scope;
}

export async function loadTableState(
  tournamentId: string,
  stageId: string | undefined,
  options: {
    /** The system on show: a stage's, else the tournament's. */
    type: SystemInput;
    rrMode?: string | null;
    /** What the reader may see of delayed games. */
    view: BroadcastView;
    /** The finished rounds, where the caller read them already. */
    completed?: readonly { roundNumber: number }[];
    /** A public table of a league (`loadCompletedRounds`). */
    publicView?: boolean;
    /** A league division counts its decided matches round by round on its own. */
    league?: boolean;
  },
): Promise<TableState> {
  const completed = (
    options.completed ?? (await loadCompletedRounds(tournamentId, stageId, undefined, { type: options.type, ...(options.publicView ? { publicView: true } : {}) }))
  ).map((r) => r.roundNumber);
  const withheld = await withheldResults(options.view, { tournamentId });
  const live: LiveScope = { withheld };
  const bracket = isBracketSystem(options.type);
  if (bracket && withheld.size === 0) return tableStateOf(completed, [], live);

  const rows = await db.round.findMany({
    where: {
      tournamentId,
      ...(stageId ? { stageId } : {}),
      // With a delay a finished round may still be under way for the public.
      status: { in: withheld.size > 0 ? ["PAIRED", "IN_PROGRESS", "COMPLETED"] : ["PAIRED", "IN_PROGRESS"] },
    },
    orderBy: { roundNumber: "asc" },
    select: {
      roundNumber: true,
      status: true,
      ...SCHEDULED_ROUND_SELECT,
      pairings: { select: { id: true, whitePlayerId: true, blackPlayerId: true, result: true, encounterResults: true } },
      teamPairings: { select: { awayTeamId: true, boardPairings: { select: { id: true, whitePlayerId: true, blackPlayerId: true, result: true } } } },
    },
  });
  const schedule = { type: options.type ?? undefined, rrMode: options.rrMode ?? null };
  const open = rows.flatMap((row): OpenRound[] => {
    const games = [...row.pairings, ...row.teamPairings.flatMap((m) => m.boardPairings)];
    const [round] = liveRounds([{ ...row, pairings: games }], { withheld, scheduled: (r) => isScheduledLoadedRound(r, schedule) });
    const paired = games.filter((g) => g.blackPlayerId !== null).length;
    if (!round) return [];
    const done = round.pairings.filter((g) => g.blackPlayerId !== null).length;
    return row.status === "COMPLETED" && done === paired ? [] : [{ round: row.roundNumber, done, total: paired }];
  });
  const unfinished = new Set(open.map((o) => o.round));
  const finished = completed.filter((n) => !unfinished.has(n));
  // A bracket is ranked by its decided rounds only.
  if (bracket) return tableStateOf(finished, [], live);
  if (options.league) {
    const state = tableStateOf(completed, [], live);
    return withheld.size === 0 ? state : { ...state, at: (round) => ((at) => at && { ...at, live })(state.at(round)) };
  }
  return tableStateOf(finished, open, live);
}
