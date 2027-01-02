// "Enter recognised results by themselves" (on unless the arbiter turns it
// off): the result a broadcast game ends with goes through the ordinary result
// entry, like that of a game played online. A result entered already is never
// touched, one taken back is not entered again.

import { db } from "@/lib/db";
import { logAudit, systemActor } from "@/lib/audit";
import { ENCOUNTER_SELECT } from "@/lib/encounter/config";
import { KO_GAMES_SELECT } from "@/lib/knockout/round-games";
import { isLineupDivision } from "@/lib/league/lineup-mode";
import { syncKoTiebreaks } from "@/lib/pairing/round-generation/ko-tiebreak-auto";
import { fireNextRoundPaired } from "@/lib/push/next-round";
import { enterIndividualResultsTx, enterTeamResultsTx } from "@/lib/results/entry";
import { loadStagePairingSystem } from "@/lib/results/round-system";
import { lockRound } from "@/lib/rounds/lock";
import { syncTournamentStatus } from "@/lib/tournament-status";
import { ROUND_WRITE_TX } from "@/lib/tx-policy";
import { BROADCAST_SUBMIT_EMAIL_SENTINEL } from "@/lib/validations/broadcast";
import { parseEncounterResults } from "@/lib/encounter/games";
import { syncGameOutcomes, type RecognisedResult } from "./outcomes";

export const BROADCAST_ACTOR_LABEL = "broadcast";

/** Rolls the entry back. */
class NotEntered extends Error {}

/** Brings games and results in step and enters the recognised ones where that is set. Never throws: the moves are stored. */
export async function settleRecognised(tournamentId: string, log: (line: string) => void = (line) => console.warn(line)): Promise<number> {
  let entered = 0;
  try {
    const { recognised } = await syncGameOutcomes(tournamentId);
    if (recognised.length === 0) return 0;
    const tournament = await db.tournament.findUnique({ where: { id: tournamentId }, select: { broadcastAutoResults: true, leagueLineups: true, ...KO_GAMES_SELECT, ...ENCOUNTER_SELECT, type: true } });
    // In a league the captains report and the director approves.
    if (!tournament?.broadcastAutoResults || isLineupDivision(tournament)) return 0;
    for (const result of recognised) {
      try {
        await enter(tournamentId, tournament, result);
        entered++;
      } catch (error) {
        // It stays a suggestion.
        if (!(error instanceof NotEntered)) log(`broadcast result not entered: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
    if (entered > 0) await syncGameOutcomes(tournamentId);
  } catch (error) {
    log(`broadcast results: ${error instanceof Error ? error.message : String(error)}`);
  }
  return entered;
}

type EntryTournament = Parameters<typeof enterIndividualResultsTx>[1]["tournament"];

async function enter(tournamentId: string, tournament: NonNullable<EntryTournament>, { roundId, entry, gameId }: RecognisedResult): Promise<void> {
  const round = await db.round.findUnique({
    where: { id: roundId },
    select: { id: true, roundNumber: true, koTiebreakStage: true, koRoundIndex: true, koBracketType: true, wamPhase: true, pairingSystem: true, stageId: true },
  });
  if (!round) throw new NotEntered();
  const individual = "results" in entry ? entry.results[0] : null;
  const stagePairingSystem = individual ? await loadStagePairingSystem(db, round) : null;

  const completed = await db.$transaction(async (tx) => {
    const status = await lockRound(tx, roundId);
    if (status === null || status === "COMPLETED") throw new NotEntered();
    if (individual) {
      const now = await tx.pairing.findUnique({ where: { id: individual.pairingId }, select: { result: true, encounterResults: true } });
      const current = individual.game === undefined ? now?.result : (parseEncounterResults(now?.encounterResults)?.[individual.game - 1] ?? "NOT_PLAYED");
      if (current !== "NOT_PLAYED") throw new NotEntered();
      // What the players reported themselves is decided by the arbiter.
      if (await tx.resultSubmission.findFirst({ where: { pairingId: individual.pairingId, status: { in: ["PENDING", "CONFIRMED"] }, submittedByEmail: { not: BROADCAST_SUBMIT_EMAIL_SENTINEL } }, select: { id: true } })) throw new NotEntered();
    } else if ("boardResults" in entry) {
      const now = await tx.boardPairing.findUnique({ where: { id: entry.boardResults[0].boardPairingId }, select: { result: true } });
      if (now?.result !== "NOT_PLAYED") throw new NotEntered();
    }
    const done = "results" in entry
      ? await enterIndividualResultsTx(tx, { round, stagePairingSystem, tournament, results: [...entry.results], overridesBefore: 0 })
      : await enterTeamResultsTx(tx, { roundId, boardResults: [...entry.boardResults], overridesBefore: 0 });
    if (!done.ok) throw new NotEntered();
    await tx.broadcastGame.update({ where: { id: gameId }, data: { autoEnteredAt: new Date() } });
    await logAudit(
      {
        tournamentId,
        actor: systemActor(BROADCAST_ACTOR_LABEL),
        type: "RESULT_ENTERED",
        entity: { type: "round", id: String(round.roundNumber) },
        meta: { roundNumber: round.roundNumber, broadcastGameId: gameId, ...("results" in entry ? entry.results[0] : { ...entry.boardResults[0], teamPlay: true }) },
      },
      tx,
    );
    return done.completed;
  }, ROUND_WRITE_TX);

  await syncTournamentStatus(tournamentId);
  if (individual) await syncKoTiebreaks(tournamentId, round.roundNumber);
  if (completed) fireNextRoundPaired(tournamentId, round.roundNumber);
}

/** After a result was entered, changed or taken back elsewhere: its broadcast game follows. Never fails the entry. */
export async function broadcastFollowsResults(tournamentId: string, roundNumber?: number): Promise<void> {
  try {
    await syncGameOutcomes(tournamentId, roundNumber);
  } catch (error) {
    console.warn(`broadcast games not updated: ${error instanceof Error ? error.message : String(error)}`);
  }
}
