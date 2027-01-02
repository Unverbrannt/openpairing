/** The bodies of /api/tournaments/[id]/byes (docs/plans/profile-broadcast-statistics.md, step 4). */
import { z } from "zod";
import { byeRulesSchema } from "@/lib/byes/rules";

export const BYE_DECISIONS = ["opponentFree", "pairWithFree", "later"] as const;

export const byeRulesPutSchema = z.object({
  rules: byeRulesSchema,
  cutoffHours: z.number().int().min(0).max(24 * 60),
  /** Only say what would change. */
  preview: z.boolean().optional(),
  /** Rounds paired already get the new points too. */
  applyToPaired: z.boolean().optional(),
});
export const byeSetSchema = z.object({
  playerId: z.string().min(1),
  roundNumber: z.number().int().min(1).max(50),
  points: z.union([z.literal(0), z.literal(0.5), z.literal(1)]),
  decision: z.enum(BYE_DECISIONS).optional(),
  /** A finished round: the standings change. */
  confirmScored: z.boolean().optional(),
});
export const byeRemoveSchema = z.object({ playerId: z.string().min(1), roundNumber: z.coerce.number().int().min(1).max(50) });
