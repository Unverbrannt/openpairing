/**
 * Byes per round of a Swiss (docs/plans/profile-broadcast-statistics.md,
 * step 4): in which rounds a player may sit out, what it is worth, how many.
 * Pure, client-safe.
 *
 * FIDE: who is known in advance not to play a round is not paired and scores
 * zero unless the tournament's rules say otherwise (C.04.2 art. 3.3). Only a
 * bye worth a win bars the player from the bye of an odd field later
 * (C.04.1 art. 4).
 */
import { z } from "zod";
import { isSystem } from "@/lib/tournament-types";

export const BYE_POINTS = [0, 0.5, 1] as const;
export type ByePoints = (typeof BYE_POINTS)[number];
export type ByeResult = "BYE" | "HALF_POINT_BYE" | "ZERO_POINT_BYE";

const pointsSchema = z.union([z.literal(0), z.literal(0.5), z.literal(1)]);
const limit = z.number().int().min(0).max(50).nullable();

export const byeRulesSchema = z.object({
  /** Round 1 first: the points of a bye there, null = none may be asked for. */
  rounds: z.array(pointsSchema.nullable()).max(50),
  /** The most byes one player may ask for; null = no limit. */
  max: limit,
  /** How many of them score; the further ones count zero. Null = all. */
  maxScoring: limit,
  /** The arbiter confirms each one. */
  approval: z.boolean(),
});
export type ByeRules = z.infer<typeof byeRulesSchema>;

export interface ByeSettings {
  rounds: number;
  byeRules?: string | null;
  pointsForRequestedBye: number;
}

/** Byes are offered where the pairing reads them: the individual Swiss. */
export const offersByes = (t: { type: string }) => isSystem(t.type as never, "SWISS");

export const toByePoints = (value: number): ByePoints => (value >= 1 ? 1 : value >= 0.5 ? 0.5 : 0);
export const byeResultOf = (points: number): ByeResult => (points >= 1 ? "BYE" : points >= 0.5 ? "HALF_POINT_BYE" : "ZERO_POINT_BYE");
export const byePointsOf = (result: string): ByePoints | null => (result === "BYE" ? 1 : result === "HALF_POINT_BYE" ? 0.5 : result === "ZERO_POINT_BYE" ? 0 : null);

export function readByeRules(text: string | null | undefined): ByeRules | null {
  if (!text) return null;
  try {
    return byeRulesSchema.parse(JSON.parse(text));
  } catch {
    return null;
  }
}

/** The rules in effect, one entry per round. Without own rules every round is open for the one set value. */
export function byeRulesOf(t: ByeSettings): ByeRules {
  const own = readByeRules(t.byeRules);
  const usual = toByePoints(t.pointsForRequestedBye);
  const length = Math.max(t.rounds, 0);
  if (!own) return { rounds: Array.from({ length }, () => usual), max: null, maxScoring: null, approval: false };
  return { ...own, rounds: Array.from({ length }, (_, i) => (i < own.rounds.length ? own.rounds[i] : usual)) };
}

export interface ByeEntry {
  round: number;
  /** Fixed by the arbiter; null = by the rules. */
  points: number | null;
}

/** What each of ONE player's byes is worth: in the order of the rounds, the first `maxScoring` score. */
export function pointsByRound(rules: ByeRules, entries: readonly ByeEntry[]): Map<number, ByePoints> {
  let scored = 0;
  const out = new Map<number, ByePoints>();
  for (const e of [...entries].sort((a, b) => a.round - b.round)) {
    const byRule = rules.rounds[e.round - 1] ?? 0;
    const points = e.points !== null ? toByePoints(e.points) : rules.maxScoring !== null && scored >= rules.maxScoring ? 0 : byRule;
    if (points > 0) scored++;
    out.set(e.round, points);
  }
  return out;
}

/** The end of the time to ask, or null: until the round is paired. */
export const byeDeadline = (startsAt: Date | null, hours: number): Date | null => (startsAt ? new Date(startsAt.getTime() - hours * 3_600_000) : null);

export type ByeRefusal = "notAllowed" | "paired" | "deadline" | "max";

/** May a player ask for this round now? `others`: the rounds they already sit out. */
export function byeRefusal(rules: ByeRules, round: number, at: { paired: boolean; deadline: Date | null; now: Date; others: number }): ByeRefusal | null {
  if (at.paired) return "paired";
  if ((rules.rounds[round - 1] ?? null) === null) return "notAllowed";
  if (at.deadline && at.now >= at.deadline) return "deadline";
  return rules.max !== null && at.others >= rules.max ? "max" : null;
}

/** Was this bye asked for, or given to the odd player? The row says it, else its result does. */
export const isRequestedBye = (row: { result: string; byeRequested?: boolean | null }): boolean => row.byeRequested ?? (row.result === "HALF_POINT_BYE" || row.result === "ZERO_POINT_BYE");

export const POINTS_TEXT: Record<ByePoints, string> = { 0: "0", 0.5: "½", 1: "1" };
