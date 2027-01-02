/** Reads and writes of byes per round (docs/plans/profile-broadcast-statistics.md, step 4). */
import type { Prisma, PrismaClient, RoundStatus } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { byeDeadline, byePointsOf, byeRefusal, byeResultOf, byeRulesOf, offersByes, pointsByRound, type ByeEntry, type ByePoints, type ByeRefusal, type ByeResult, type ByeRules, type ByeSettings } from "./rules";

type Client = PrismaClient | Prisma.TransactionClient;
const COUNTS = ["AUTO", "APPROVED"] as const;

/** The result row of each requested bye of a round: what the pairing of that round writes. */
export async function requestedByeResults(client: Pick<Client, "excludedRound">, tournament: ByeSettings & { id: string }, roundNumber: number, playerIds: readonly string[]): Promise<(playerId: string) => ByeResult> {
  // A round added beyond the planned ones is worth what every round is.
  const rules = byeRulesOf({ ...tournament, rounds: Math.max(tournament.rounds || 0, roundNumber) });
  const entries = playerIds.length === 0 ? [] : await client.excludedRound.findMany({
    where: { playerId: { in: [...playerIds] }, status: { in: [...COUNTS] }, round: { tournamentId: tournament.id, roundNumber: { lte: roundNumber } } },
    select: { playerId: true, points: true, round: { select: { roundNumber: true } } },
  });
  const byPlayer = Map.groupBy(entries, (e) => e.playerId);
  return (id) => {
    const own: ByeEntry[] = (byPlayer.get(id) ?? []).flatMap((e) => (e.round ? [{ round: e.round.roundNumber, points: e.points ?? null }] : []));
    if (!own.some((e) => e.round === roundNumber)) own.push({ round: roundNumber, points: null });
    return byeResultOf(pointsByRound(rules, own).get(roundNumber) ?? 0);
  };
}

export interface ByeRoundInfo {
  round: number;
  /** What the rules give; null = not allowed. */
  points: ByePoints | null;
  status: RoundStatus | "FUTURE";
  startsAt: string | null;
  deadline: string | null;
}

/** Every round with its points, start and deadline. */
export async function loadByeRounds(client: Client, t: ByeSettings & { id: string; byeRequestCutoffHours: number }): Promise<ByeRoundInfo[]> {
  const [rounds, schedule] = await Promise.all([
    client.round.findMany({ where: { tournamentId: t.id }, select: { roundNumber: true, status: true } }),
    client.roundSchedule.findMany({ where: { tournamentId: t.id }, select: { roundNumber: true, dateTime: true } }),
  ]);
  const status = new Map(rounds.map((r) => [r.roundNumber, r.status]));
  const start = new Map(schedule.map((s) => [s.roundNumber, s.dateTime]));
  return byeRulesOf(t).rounds.map((points, i) => {
    const at = start.get(i + 1) ?? null;
    return { round: i + 1, points, status: status.get(i + 1) ?? "FUTURE", startsAt: at?.toISOString() ?? null, deadline: byeDeadline(at, t.byeRequestCutoffHours)?.toISOString() ?? null };
  });
}

/** A round as one player sees it: may they ask, what have they got? */
export interface PlayerByeRound extends ByeRoundInfo {
  refusal: ByeRefusal | null;
  bye: { status: "ACTIVE" | "PENDING" | "REJECTED"; points: ByePoints; canCancel: boolean } | null;
}

export function playerByeRounds(rules: ByeRules, rounds: readonly ByeRoundInfo[], entries: readonly (ByeEntry & { status: string; byPlayer: boolean })[], now = new Date()): PlayerByeRound[] {
  const valid = entries.filter((e) => e.status !== "REJECTED");
  const worth = pointsByRound(rules, valid);
  return rounds.map((r) => {
    const own = entries.find((e) => e.round === r.round);
    const paired = r.status !== "FUTURE" && r.status !== "PENDING";
    const open = !paired && !(r.deadline && now >= new Date(r.deadline));
    return {
      ...r,
      refusal: byeRefusal(rules, r.round, { paired, deadline: r.deadline ? new Date(r.deadline) : null, now, others: valid.length }),
      bye: own ? { status: own.status === "REJECTED" ? "REJECTED" : own.status === "PENDING" ? "PENDING" : "ACTIVE", points: worth.get(r.round) ?? 0, canCancel: open && own.byPlayer && own.status !== "REJECTED" } : null,
    };
  });
}

/** One player's rounds. */
export async function loadPlayerByes(t: ByeSettings & { id: string; byeRequestCutoffHours: number }, playerId: string): Promise<PlayerByeRound[]> {
  const [rounds, entries] = await Promise.all([
    loadByeRounds(db, t),
    db.excludedRound.findMany({ where: { playerId, round: { tournamentId: t.id } }, select: { status: true, points: true, requestedBy: true, round: { select: { roundNumber: true } } } }),
  ]);
  return playerByeRounds(byeRulesOf(t), rounds, entries.map((e) => ({ round: e.round.roundNumber, points: e.points, status: e.status, byPlayer: e.requestedBy === "PLAYER" })));
}

/** The round's row, made as a placeholder when it is not paired yet; the pairing takes it over. */
export async function roundForBye(tx: Client, tournamentId: string, roundNumber: number) {
  return tx.round.upsert({ where: { tournamentId_roundNumber: { tournamentId, roundNumber } }, create: { tournamentId, roundNumber, status: "PENDING" }, update: {} });
}

/** The byes chosen with a registration become the player's own. Rounds paired or closed meanwhile are left out. */
export async function takeRegistrationByes(tournamentId: string, playerId: string, playerData: unknown): Promise<void> {
  const wanted = registrationByes(playerData);
  if (wanted.length === 0) return;
  const t = await db.tournament.findUnique({ where: { id: tournamentId } });
  if (!t) return;
  const rules = byeRulesOf(t);
  const rounds = new Map((await loadByeRounds(db, t)).map((r) => [r.round, r]));
  let taken = 0;
  for (const n of wanted) {
    const r = rounds.get(n);
    // The deadline was kept when the registration was made.
    if (!r || byeRefusal(rules, n, { paired: r.status !== "FUTURE" && r.status !== "PENDING", deadline: null, now: new Date(), others: taken })) continue;
    const round = await roundForBye(db, tournamentId, n);
    await db.excludedRound.upsert({ where: { playerId_roundId: { playerId, roundId: round.id } }, create: { playerId, roundId: round.id, status: rules.approval ? "PENDING" : "APPROVED", requestedBy: "PLAYER", requestedAt: new Date() }, update: {} });
    taken++;
  }
}

/** The rounds a registration wants to sit out. */
export function registrationByes(playerData: unknown): number[] {
  const list = (playerData as { byeRounds?: unknown } | null)?.byeRounds;
  return Array.isArray(list) ? [...new Set(list.filter((n): n is number => Number.isInteger(n) && n > 0))].sort((a, b) => a - b) : [];
}

export interface ByeBoardEntry {
  id: string;
  playerId: string;
  name: string;
  round: number;
  status: "APPROVED" | "PENDING" | "REJECTED";
  byPlayer: boolean;
  points: ByePoints;
  /** Not what the rules say: another value, or a round without byes. */
  deviates: boolean;
  /** The points that no change of the rules touches by itself: the arbiter's. */
  fixed: number | null;
  roundId: string;
  paired: boolean;
}

/** Every bye of a tournament, as the arbiter sees them. */
export async function loadByeBoard(t: ByeSettings & { id: string }, client: Client = db): Promise<ByeBoardEntry[]> {
  const rules = byeRulesOf(t);
  const rows = await client.excludedRound.findMany({
    where: { round: { tournamentId: t.id }, player: { active: true } },
    select: { id: true, playerId: true, status: true, requestedBy: true, points: true, player: { select: { name: true } }, round: { select: { id: true, roundNumber: true, status: true } } },
  });
  const paired = rows.filter((r) => r.round.status !== "PENDING" && r.status !== "REJECTED");
  const given = new Map(
    paired.length === 0 ? [] : (await client.pairing.findMany({ where: { roundId: { in: paired.map((r) => r.round.id) }, blackPlayerId: null }, select: { roundId: true, whitePlayerId: true, result: true } })).map((p) => [`${p.roundId} ${p.whitePlayerId}`, byePointsOf(p.result)]),
  );
  const worth = new Map([...Map.groupBy(rows.filter((r) => r.status !== "REJECTED"), (r) => r.playerId)].map(([id, own]) => [id, pointsByRound(rules, own.map((r) => ({ round: r.round.roundNumber, points: given.get(`${r.round.id} ${id}`) ?? r.points })))]));
  return rows
    .map((r): ByeBoardEntry => {
      const points = worth.get(r.playerId)?.get(r.round.roundNumber) ?? 0;
      const fixed = given.get(`${r.round.id} ${r.playerId}`) ?? r.points;
      const byRule = rules.rounds[r.round.roundNumber - 1] ?? null;
      return { id: r.id, playerId: r.playerId, name: r.player.name, round: r.round.roundNumber, status: r.status === "AUTO" ? "APPROVED" : r.status, byPlayer: r.requestedBy === "PLAYER", points, deviates: byRule === null || (fixed !== null && fixed !== byRule), fixed: r.points, roundId: r.round.id, paired: r.round.status !== "PENDING" };
    })
    .sort((a, b) => a.name.localeCompare(b.name) || a.round - b.round);
}

/** What other rules would change: byes with other points, and byes in rounds that would allow none. */
export interface ByeChange {
  id: string;
  name: string;
  round: number;
  from: ByePoints;
  to: ByePoints;
  /** The round allows none any more; the bye stays with its points. */
  closed: boolean;
  /** The round is paired: changed only when the arbiter says so. */
  paired: boolean;
}

export function byeChanges(next: ByeRules, board: readonly ByeBoardEntry[], stored: ReadonlyMap<string, number | null>, pairedRounds: ReadonlySet<number>): ByeChange[] {
  const out: ByeChange[] = [];
  for (const own of Map.groupBy(board.filter((e) => e.status !== "REJECTED"), (e) => e.playerId).values()) {
    const closed = (e: ByeBoardEntry) => (next.rounds[e.round - 1] ?? null) === null;
    const worth = pointsByRound(next, own.map((e) => ({ round: e.round, points: stored.get(e.id) ?? (closed(e) ? e.points : null) })));
    for (const e of own) {
      const to = worth.get(e.round) ?? 0;
      if (to !== e.points || (closed(e) && !e.deviates)) out.push({ id: e.id, name: e.name, round: e.round, from: e.points, to, closed: closed(e), paired: pairedRounds.has(e.round) });
    }
  }
  return out.sort((a, b) => a.round - b.round || a.name.localeCompare(b.name));
}

/** The first bye of a registration the rules do not allow. */
export async function refusedRegistrationBye(t: ByeSettings & { id: string; type: string; byeRequestCutoffHours: number }, players: readonly { byeRounds?: number[] }[]): Promise<{ round: number; reason: ByeRefusal } | null> {
  if (!players.some((p) => p.byeRounds?.length)) return null;
  const rules = byeRulesOf(t);
  const rounds = new Map((await loadByeRounds(db, t)).map((r) => [r.round, r]));
  for (const p of players) {
    for (const [i, round] of registrationByes(p).entries()) {
      const r = rounds.get(round);
      const reason = !r || !offersByes(t) ? "notAllowed" : byeRefusal(rules, round, { paired: r.status !== "FUTURE" && r.status !== "PENDING", deadline: r.deadline ? new Date(r.deadline) : null, now: new Date(), others: i });
      if (reason) return { round, reason };
    }
  }
  return null;
}
