/**
 * Byes entered, changed and removed by the arbiter, after the deadline and
 * against the rules too (docs/plans/profile-broadcast-statistics.md, step 4).
 * A round already paired is never paired anew here: the arbiter says what
 * becomes of the game.
 */
import type { Prisma, Tournament } from "@/generated/prisma/client";
import { hasEncounterGames } from "@/lib/encounter/games";
import { allocatedByeResult } from "@/lib/encounter/pairing-input";
import { deleteOnlineMirror } from "@/lib/online/mirror";
import { loadRoundPairings, writeRoundStatus } from "@/lib/results/apply";
import { loadStagePairingSystem } from "@/lib/results/round-system";
import { individualRoundStatusAfterEntry } from "@/lib/results/round-status";
import { lockRound, lockRounds } from "@/lib/rounds/lock";
import { byeResultOf, byeRulesOf, type ByePoints, type ByeRules } from "./rules";
import type { BYE_DECISIONS } from "@/lib/validations/byes";
import { byeChanges, loadByeBoard, roundForBye, type ByeBoardEntry, type ByeChange } from "./store";

type Tx = Prisma.TransactionClient;

/** What becomes of the opponent when a paired player sits out. */
export type ByeDecision = (typeof BYE_DECISIONS)[number];

export type SetByeOutcome =
  | { kind: "ok"; roundId: string; before: { points: number | null } | null; pending: boolean; paired: boolean }
  /** `played`: their game has a result or has begun; `scored`: a finished round changes only when confirmed. */
  | { kind: "refused"; reason: "played" | "scored" | "fide" }
  | { kind: "decide"; opponent: string; free: string | null };

export async function setBye(
  tx: Tx,
  tournament: Tournament,
  input: { playerId: string; roundNumber: number; points: ByePoints; decision?: ByeDecision; confirmScored?: boolean },
): Promise<SetByeOutcome> {
  const { playerId, roundNumber, points, decision } = input;
  const round = await roundForBye(tx, tournament.id, roundNumber);
  const status = await lockRound(tx, round.id);
  const key = { playerId_roundId: { playerId, roundId: round.id } };
  const before = await tx.excludedRound.findUnique({ where: key, select: { points: true } });
  const store = (state: "APPROVED" | "PENDING") =>
    tx.excludedRound.upsert({ where: key, create: { playerId, roundId: round.id, status: state, requestedBy: "ARBITER", requestedAt: new Date(), points }, update: { status: state, points } });
  const done = (pending = false): SetByeOutcome => ({ kind: "ok", roundId: round.id, before, pending, paired: status !== "PENDING" });

  if (status === null || status === "PENDING") {
    await store("APPROVED");
    return done();
  }
  const row = await tx.pairing.findFirst({
    where: { roundId: round.id, OR: [{ whitePlayerId: playerId }, { blackPlayerId: playerId }] },
    include: { whitePlayer: { select: { name: true } }, blackPlayer: { select: { name: true } }, onlineGame: { select: { id: true } } },
  });
  if (status === "COMPLETED" && !input.confirmScored) return { kind: "refused", reason: "scored" };
  if (!row || row.blackPlayerId === null) {
    // Sits out already, or is not in the round: only the points change.
    const data = { result: byeResultOf(points), byeRequested: true };
    if (row) await tx.pairing.update({ where: { id: row.id }, data });
    else await tx.pairing.create({ data: { ...data, roundId: round.id, whitePlayerId: playerId, blackPlayerId: null, boardNumber: await nextBoard(tx, round.id) } });
    await store("APPROVED");
    return done();
  }
  if (row.result !== "NOT_PLAYED" || hasEncounterGames(row) || row.onlineGame) return { kind: "refused", reason: "played" };
  const white = row.whitePlayerId === playerId;
  const opponent = white ? { id: row.blackPlayerId, name: row.blackPlayer?.name ?? "" } : { id: row.whitePlayerId, name: row.whitePlayer.name };
  const free = await freePlayer(tx, tournament.id, round.id, opponent.id);
  if (!decision || (decision === "pairWithFree" && !free)) return { kind: "decide", opponent: opponent.name, free: free?.name ?? null };
  if (decision === "later") {
    await store("PENDING");
    return done(true);
  }
  // Pairings by hand end the FIDE mode: that is asked in the pairing editor.
  if (tournament.fideMode === "ACTIVE") return { kind: "refused", reason: "fide" };
  const board = await nextBoard(tx, round.id);
  if (decision === "pairWithFree") {
    // The opponent keeps the colour and the board.
    await tx.pairing.delete({ where: { id: free!.rowId } });
    await tx.pairing.update({ where: { id: row.id }, data: { ...(white ? { whitePlayerId: free!.id } : { blackPlayerId: free!.id }), isManual: true } });
  } else {
    const result = allocatedByeResult(tournament);
    await tx.pairing.update({ where: { id: row.id }, data: { whitePlayerId: opponent.id, blackPlayerId: null, result, byeRequested: result === "BYE" ? null : false, isManual: true, boardNumber: board } });
  }
  await tx.pairing.create({ data: { roundId: round.id, whitePlayerId: playerId, blackPlayerId: null, result: byeResultOf(points), byeRequested: true, boardNumber: board + 1, isManual: true } });
  await tx.broadcastGame.updateMany({ where: { pairingId: row.id }, data: { pairingId: null } });
  await deleteOnlineMirror(tx, [round.id]);
  await store("APPROVED");
  if (status === "IN_PROGRESS") {
    const next = individualRoundStatusAfterEntry({ ...round, stagePairingSystem: await loadStagePairingSystem(tx, round), status }, tournament, await loadRoundPairings(tx, round.id));
    await writeRoundStatus(tx, round.id, next);
  }
  return done();
}

async function nextBoard(tx: Tx, roundId: string): Promise<number> {
  return ((await tx.pairing.aggregate({ where: { roundId }, _max: { boardNumber: true } }))._max.boardNumber ?? 0) + 1;
}

/** The round's odd player, when they have not met `opponentId` yet. */
async function freePlayer(tx: Tx, tournamentId: string, roundId: string, opponentId: string): Promise<{ id: string; name: string; rowId: string } | null> {
  const rows = await tx.pairing.findMany({ where: { roundId, blackPlayerId: null, OR: [{ byeRequested: false }, { byeRequested: null, result: "BYE" }] }, select: { id: true, whitePlayerId: true, whitePlayer: { select: { name: true } } } });
  if (rows.length !== 1) return null;
  const [row] = rows;
  // Asked for, or a late entrant's: not the system's bye.
  if (await tx.excludedRound.count({ where: { roundId, playerId: row.whitePlayerId, status: { not: "REJECTED" } } })) return null;
  const pair = [row.whitePlayerId, opponentId];
  const met = await tx.pairing.count({ where: { round: { tournamentId }, whitePlayerId: { in: pair }, blackPlayerId: { in: pair } } });
  const forbidden = await tx.forbiddenPair.count({ where: { tournamentId, player1Id: { in: pair }, player2Id: { in: pair } } });
  return met + forbidden > 0 ? null : { id: row.whitePlayerId, name: row.whitePlayer.name, rowId: row.id };
}

export type RemoveByeOutcome = { kind: "ok"; rejected: boolean } | { kind: "none" } | { kind: "paired" };

/** Before the round is paired. A player's own wish is refused, so the player sees what became of it. */
export async function removeBye(tx: Tx, tournamentId: string, playerId: string, roundNumber: number): Promise<RemoveByeOutcome> {
  const round = await tx.round.findUnique({ where: { tournamentId_roundNumber: { tournamentId, roundNumber } }, select: { id: true } });
  if (!round) return { kind: "none" };
  const status = await lockRound(tx, round.id);
  const entry = await tx.excludedRound.findUnique({ where: { playerId_roundId: { playerId, roundId: round.id } } });
  if (!entry) return { kind: "none" };
  if (status !== "PENDING" && entry.status !== "PENDING") return { kind: "paired" };
  if (entry.requestedBy === "PLAYER") await tx.excludedRound.update({ where: { id: entry.id }, data: { status: "REJECTED", points: null } });
  else await tx.excludedRound.delete({ where: { id: entry.id } });
  return { kind: "ok", rejected: entry.requestedBy === "PLAYER" };
}

export interface RulesChange {
  rules: ByeRules;
  cutoffHours: number;
  /** Rounds paired already get the new points too. */
  applyToPaired?: boolean;
}

/** The byes other rules would change. */
export async function previewByeRules(tournament: Tournament, rules: ByeRules): Promise<ByeChange[]> {
  return changesOf(tournament, rules, await loadByeBoard(tournament));
}

function changesOf(tournament: Tournament, rules: ByeRules, board: readonly ByeBoardEntry[]): ByeChange[] {
  return byeChanges(byeRulesOf({ ...tournament, byeRules: JSON.stringify(rules) }), board, new Map(board.map((e) => [e.id, e.fixed])), new Set(board.filter((e) => e.paired).map((e) => e.round)));
}

/** Writes the rules. Byes of closed rounds keep their points; those of paired rounds change only on request. */
export async function writeByeRules(tx: Tx, tournament: Tournament, change: RulesChange): Promise<ByeChange[]> {
  // Read in the transaction: the embedded database has one connection only.
  const entries = await loadByeBoard(tournament, tx);
  const changes = changesOf(tournament, change.rules, entries);
  const board = new Map(entries.map((e) => [e.id, e]));
  await lockRounds(tx, [...new Set([...board.values()].filter((e) => e.paired).map((e) => e.roundId))]);
  const changed = new Map(changes.map((c) => [c.id, c]));
  for (const e of board.values()) {
    const c = changed.get(e.id);
    if (e.paired && c && change.applyToPaired) {
      await tx.pairing.updateMany({ where: { roundId: e.roundId, whitePlayerId: e.playerId, blackPlayerId: null }, data: { result: byeResultOf(c.to), byeRequested: true } });
      await tx.excludedRound.update({ where: { id: e.id }, data: { points: c.to } });
    } else if (e.paired || c?.closed) {
      await tx.excludedRound.update({ where: { id: e.id }, data: { points: e.points } });
    }
  }
  await tx.tournament.update({ where: { id: tournament.id }, data: { byeRules: JSON.stringify(change.rules), byeRequestCutoffHours: change.cutoffHours } });
  return changes;
}

