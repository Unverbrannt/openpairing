import type { TimeControlType } from "@/generated/prisma/client";
import { readSections } from "@/lib/match-format/sections";
import { roundPhasesOf, type PhasesTournament } from "@/lib/round-phases/phases";

/** The formats a tournament is played in: of its sections of rounds and of the games of a match. */
export function formatsOf(tournament: (PhasesTournament & { matchSections?: string | null }) | null): TimeControlType[] {
  return [...(roundPhasesOf(tournament)?.sections ?? []), ...(readSections(tournament?.matchSections) ?? [])].map((s) => s.format);
}
