/**
 * An account's own player details: what the registration forms start with
 * (docs/plans/profile-broadcast-statistics.md, step 3). Pure, client-safe.
 */
import { z } from "zod";
import type { FideRatingFlavour } from "@/lib/rating-lists/fide-fallback";
import { registrationFormSchema } from "@/lib/validations/registration";

const short = z.string().trim().max(200).optional();

/** The registration's fields that describe the person, never the consents. */
export const playerDetailsSchema = registrationFormSchema
  .pick({ name: true, title: true, ratingNational: true, ratingInternational: true, fideId: true, nationalId: true, birthDate: true, federation: true, sex: true, club: true, clubNumber: true, pkz: true, dwzIndex: true })
  .extend({ name: z.string().trim().min(1).max(200), title: short, fideId: short, nationalId: short, federation: short, sex: short, club: short, pkz: short });

export type PlayerDetails = z.infer<typeof playerDetailsSchema>;

/** Where a rating was looked up, and the state of that list. */
export interface RatingState {
  /** The list's date as an ISO day, or the period it names itself. */
  asOf: string;
  list: "DWZ" | FideRatingFlavour;
}
export interface RatingStates {
  national: RatingState | null;
  fide: RatingState | null;
}

/** The fields the form shows: a change of one of them is worth saving. */
export const SHOWN_FIELDS = ["name", "title", "federation", "ratingNational", "ratingInternational", "fideId", "nationalId", "birthDate", "sex", "club"] as const satisfies readonly (keyof PlayerDetails)[];

const filled = (v: unknown) => (v === undefined || v === null || v === "" || v === 0 ? null : String(v).trim());

/**
 * What differs between the form and what it started with. A year instead of
 * the stored date (the tournament asks for no more) is no change.
 */
export function changedFields(from: Partial<PlayerDetails> | null, to: Partial<PlayerDetails>): (typeof SHOWN_FIELDS)[number][] {
  return SHOWN_FIELDS.filter((key) => {
    const [a, b] = [filled(from?.[key]), filled(to[key])];
    if (key === "birthDate" && a && b && b.length === 4) return a.slice(0, 4) !== b;
    return a !== b;
  });
}

/** The details after a registration: its values, without losing what the form did not ask for. */
export function mergedDetails(saved: Partial<PlayerDetails> | null, form: Partial<PlayerDetails>): Partial<PlayerDetails> {
  const merged = { ...saved, ...form };
  if (form.birthDate?.length === 4 && saved?.birthDate?.startsWith(form.birthDate)) merged.birthDate = saved.birthDate;
  return merged;
}

/** The stored JSON, or null when it is no details. */
export function readPlayerDetails(value: unknown): PlayerDetails | null {
  const parsed = playerDetailsSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}

/** The details among a registration's values: no consents, nothing about the tournament. */
export function detailsIn(form: Partial<PlayerDetails> & object): Partial<PlayerDetails> {
  const keys = Object.keys(playerDetailsSchema.shape) as (keyof PlayerDetails)[];
  return Object.fromEntries(keys.filter((k) => form[k] !== undefined && form[k] !== "").map((k) => [k, form[k]]));
}
