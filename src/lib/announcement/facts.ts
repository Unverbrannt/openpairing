/** The facts of a tournament an announcement is made of; what nobody entered is missing, never made up. */
import { createHash } from "node:crypto";
import type { Prisma } from "@/generated/prisma/client";
import { isSeveralDays, readAccommodations } from "@/lib/accommodation/schema";
import { byeRulesOf, offersByes } from "@/lib/byes/rules";
import { db } from "@/lib/db";
import { feeSettings } from "@/lib/fees/tiers";
import { readSections } from "@/lib/match-format/sections";
import { roundPhasesOf } from "@/lib/round-phases/phases";
import { isKnockoutTournament } from "@/lib/tournament-types";
import { ANNOUNCEMENT_SECTIONS, type AnnouncementOptions, type AnnouncementSection } from "./options";

const SELECT = {
  id: true, name: true, publicSlug: true, type: true, isMatch: true, organizer: true, organizerAddress: true, postalCode: true, location: true, dateFrom: true, dateTo: true,
  rounds: true, koTotalRounds: true, timeControl: true, timeControlType: true, matchSections: true, encounterSections: true, roundPhases: true, ratedFide: true, ratedNational: true, fideRatingType: true,
  entryFeeAmount: true, entryFeeTiers: true, prizeCurrency: true, registrationOpen: true, isInviteOnly: true, registrationDeadline: true, registrationMaxPlayers: true,
  byeRules: true, pointsForRequestedBye: true, byeRequestCutoffHours: true, accommodations: true, director: true, chiefArbiter: true, email: true, website: true,
  roundSchedules: { orderBy: { roundNumber: "asc" }, select: { roundNumber: true, dateTime: true, graceMinutes: true } },
  tiebreakConfigs: { orderBy: { priority: "asc" }, select: { tiebreakType: true } },
  prizeConfigs: { orderBy: { place: "asc" }, select: { place: true, amount: true } },
  categoryConfigs: { orderBy: { priority: "asc" }, select: { name: true, prizeAmounts: true } },
} satisfies Prisma.TournamentSelect;
export type AnnouncementRow = Prisma.TournamentGetPayload<{ select: typeof SELECT }>;

export const loadAnnouncementRow = (id: string) => db.tournament.findUniqueOrThrow({ where: { id }, select: SELECT });

const iso = (d: Date | null) => d?.toISOString() ?? null;
const some = <T>(list: readonly T[]) => (list.length > 0 ? [...list] : null);

/** One entry per section; null: nothing entered. */
export function announcementFacts(t: AnnouncementRow) {
  const phases = roundPhasesOf(t);
  const sections = readSections(t.matchSections) ?? readSections(t.encounterSections);
  const fee = feeSettings(t);
  const categories = t.categoryConfigs.filter((c) => c.prizeAmounts.length > 0).map((c) => ({ name: c.name, amounts: c.prizeAmounts }));
  const people = { director: t.director?.trim() || null, chiefArbiter: t.chiefArbiter?.trim() || null, email: t.email?.trim() || null, website: t.website?.trim() || null };
  const grace = t.roundSchedules.find((r) => r.graceMinutes !== null)?.graceMinutes ?? null;
  return {
    organizer: t.organizer?.trim() ? { name: t.organizer.trim(), address: t.organizerAddress?.trim() || null } : null,
    venue: t.location?.trim() ? { location: t.location.trim(), postalCode: t.postalCode?.trim() || null } : null,
    dates: t.dateFrom ? { from: iso(t.dateFrom), to: iso(t.dateTo) } : null,
    schedule: some(t.roundSchedules.map((r) => ({ round: r.roundNumber, at: iso(r.dateTime)! }))),
    // A knockout's rounds follow from its field.
    mode: { type: t.isMatch ? ("MATCH" as const) : t.type, rounds: isKnockoutTournament(t.type) ? null : t.rounds },
    timeControl: phases ? { phases, rounds: t.rounds } : sections ? { sections } : t.timeControl?.trim() ? { text: t.timeControl.trim(), type: t.timeControlType } : null,
    grace: grace === null ? null : { minutes: grace },
    tiebreaks: some(t.tiebreakConfigs.map((c) => c.tiebreakType).filter((x) => x !== "POINTS")),
    rated: { national: t.ratedNational, fide: t.ratedFide ? t.fideRatingType : null },
    fee: fee.amount === null ? null : { amount: fee.amount, tiers: fee.tiers, currency: t.prizeCurrency },
    prizes: t.prizeConfigs.length + categories.length > 0 ? { places: t.prizeConfigs, categories, currency: t.prizeCurrency } : null,
    registration: t.registrationOpen || t.registrationDeadline ? { online: t.registrationOpen && !t.isInviteOnly ? t.publicSlug || t.id : null, deadline: iso(t.registrationDeadline) } : null,
    capacity: t.registrationMaxPlayers ? { max: t.registrationMaxPlayers } : null,
    byes: offersByes(t) ? { rules: byeRulesOf(t), cutoffHours: t.byeRequestCutoffHours } : null,
    accommodations: some(readAccommodations(t.accommodations)),
    contact: Object.values(people).some(Boolean) ? people : null,
  } satisfies Record<AnnouncementSection, unknown>;
}
export type AnnouncementFacts = ReturnType<typeof announcementFacts>;

/** What the arbiter may want to enter. Byes and a knockout's tiebreaks are nothing to miss. */
export function missingFacts(t: AnnouncementRow, facts = announcementFacts(t)): (AnnouncementSection | "scheduleIncomplete")[] {
  const out: (AnnouncementSection | "scheduleIncomplete")[] = ANNOUNCEMENT_SECTIONS.filter((key) => {
    if (facts[key] !== null || key === "byes") return false;
    if (key === "tiebreaks") return !isKnockoutTournament(t.type);
    return key !== "accommodations" || isSeveralDays(t.dateFrom, t.dateTo);
  });
  if (facts.schedule && facts.mode.rounds && facts.schedule.length < facts.mode.rounds) out.push("scheduleIncomplete");
  return out;
}

const digest = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex").slice(0, 16);

/** A mark per printed section and one for the choices: what a later comparison needs. */
export function factMarks(t: AnnouncementRow, options: AnnouncementOptions, logoKey: string | null): Record<string, string> {
  const facts = announcementFacts(t);
  return {
    name: digest(t.name),
    ...Object.fromEntries(ANNOUNCEMENT_SECTIONS.filter((k) => !options.hidden.includes(k)).map((k) => [k, digest(facts[k])])),
    options: digest([options.locale, [...options.hidden].sort(), options.intro, options.texts, options.qr, options.logo && logoKey]),
  };
}

/** The sections whose facts changed since; the arbiter's own choices are told apart. */
export function changedSince(stored: unknown, now: Record<string, string>): { facts: (AnnouncementSection | "name")[]; options: boolean } {
  const then = (stored ?? {}) as Record<string, string>;
  const both = (["name", ...ANNOUNCEMENT_SECTIONS] as const).filter((k) => then[k] !== undefined && now[k] !== undefined && then[k] !== now[k]);
  return { facts: both, options: then.options !== now.options };
}
