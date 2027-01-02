/**
 * Which rating a tournament really shows: the name over the column and the
 * mark beside a number that comes from another list
 * (docs/plans/profile-broadcast-statistics.md, step 2). Pure, client-safe.
 */
import { getPlayerRating } from "@/lib/pairing/converter";
import { fideFallbackOrder, fideRatingTypeForTimeControl, type FideRatingFlavour } from "./fide-fallback";
import type { SortingDisplay, TimeControlType } from "@/generated/prisma/client";

export const FIDE_LISTS = ["FIDE_STANDARD", "FIDE_RAPID", "FIDE_BLITZ"] as const satisfies readonly FideRatingFlavour[];
export type RatingSource = FideRatingFlavour | "NATIONAL";

/** The lists' own names, the same in every language. */
export const FIDE_LIST_NAME: Record<FideRatingFlavour, string> = { FIDE_STANDARD: "FIDE Standard", FIDE_RAPID: "FIDE Rapid", FIDE_BLITZ: "FIDE Blitz" };

/** Every source's name. */
export const RATING_NAME: Record<RatingSource, string> = { ...FIDE_LIST_NAME, NATIONAL: "National" };

/** Beside a number. */
export const RATING_SHORT: Record<RatingSource, string> = { FIDE_STANDARD: "Std", FIDE_RAPID: "Rapid", FIDE_BLITZ: "Blitz", NATIONAL: "Nat" };

export const fideListOf = (value: string | null | undefined): FideRatingFlavour => FIDE_LISTS.find((l) => l === value) ?? "FIDE_STANDARD";

/** `Player.fideRatings`: what the FIDE lists said about a player when last asked. */
export interface FideRatings {
  fideId: string;
  /** The list `ratingInternational` is from; null = typed in, or from no list we have. */
  used: FideRatingFlavour | null;
  ratings: Partial<Record<FideRatingFlavour, number>>;
}

export function readFideRatings(value: unknown): FideRatings | null {
  const v = value as FideRatings | null;
  return v && typeof v === "object" && typeof v.fideId === "string" && typeof v.ratings === "object" ? v : null;
}

/** The number a tournament of `list` takes, by the set replacement order. */
export function pickFideRating(ratings: FideRatings["ratings"], list: string | null | undefined): { value: number; from: FideRatingFlavour } | null {
  for (const from of fideFallbackOrder(list) as readonly FideRatingFlavour[]) if (ratings[from]) return { value: ratings[from], from };
  return null;
}

/** The list a number is from, the tournament's own first. */
export const listOfRating = (ratings: FideRatings["ratings"], value: number, list: string | null | undefined): FideRatingFlavour | null =>
  (fideFallbackOrder(list) as readonly FideRatingFlavour[]).find((l) => value > 0 && ratings[l] === value) ?? null;

export interface RatedPlayer {
  id: string;
  name?: string;
  ratingNational: number;
  ratingInternational: number;
  ratingNationalAtStart?: number | null;
  ratingInternationalAtStart?: number | null;
  fideRatings?: unknown;
}
export interface RatingSettings {
  sortingDisplay: SortingDisplay;
  fideRatingType: string | null;
  /** The formats the tournament is played in, by round or by game of a match. */
  formats?: readonly (TimeControlType | null | undefined)[];
}

export interface UsedRatings {
  /** What the column holds; null = nobody has a rating. */
  head: RatingSource | null;
  /** The rating the tournament counts for a player. */
  rating: (playerId: string) => number;
  /** Set where a player's number is from another list than the heading says. */
  mark: (playerId: string) => RatingSource | null;
  /** The same for the column of FIDE numbers only. */
  fideMark: (playerId: string) => RatingSource | null;
  /** "Name (FIDE Standard)" of everyone with a mark. */
  others: string[];
  /** The lists of a tournament in several formats, one column each; empty for one format. */
  formats: FideRatingFlavour[];
  /** A player's number in one of the lists, 0 = none known. */
  listRating: (playerId: string, list: FideRatingFlavour) => number;
}

const NATIONAL_FIRST: readonly string[] = ["NAT_THEN_INT_RATING", "NATIONAL_RATING", "NATIONAL_RATING_ONLY"];

export function usedRatings(players: readonly RatedPlayer[], settings: RatingSettings): UsedRatings {
  const own = fideListOf(settings.fideRatingType);
  const by = new Map(
    players.map((p) => {
      const nat = p.ratingNationalAtStart || p.ratingNational;
      const int = p.ratingInternationalAtStart || p.ratingInternational;
      const rating = getPlayerRating(nat, int, settings.sortingDisplay);
      // Equal numbers: the one the setting asks for first.
      const national = rating > 0 && rating === nat && (rating !== int || NATIONAL_FIRST.includes(settings.sortingDisplay));
      const fide = int > 0 ? (readFideRatings(p.fideRatings)?.used ?? own) : null;
      const noted = readFideRatings(p.fideRatings)?.ratings ?? {};
      const lists = int > 0 && !noted[fide ?? own] ? { ...noted, [fide ?? own]: int } : noted;
      return [p.id, { rating, from: rating > 0 ? (national ? ("NATIONAL" as const) : (fide ?? own)) : null, fide, lists }] as const;
    }),
  );
  const sources = new Set([...by.values()].flatMap((r) => r.from ?? []));
  const head = sources.size === 0 ? null : sources.size === 1 ? [...sources][0] : NATIONAL_FIRST.includes(settings.sortingDisplay) ? "NATIONAL" : own;
  const mark = (id: string) => {
    const from = by.get(id)?.from ?? null;
    return from !== null && from !== head ? from : null;
  };
  return {
    head,
    mark,
    others: players.flatMap((p) => {
      const from = mark(p.id);
      return from && p.name ? [`${p.name} (${RATING_NAME[from]})`] : [];
    }),
    formats: formatLists(settings.formats ?? []),
    listRating: (id, list) => by.get(id)?.lists[list] ?? 0,
    rating: (id) => by.get(id)?.rating ?? 0,
    fideMark: (id) => {
      const fide = by.get(id)?.fide ?? null;
      return fide !== null && fide !== own ? fide : null;
    },
  };
}

/** The lists of a tournament played in several formats, in the order they come; empty for one format. */
export function formatLists(formats: readonly (TimeControlType | null | undefined)[]): FideRatingFlavour[] {
  const lists = [...new Set(formats.flatMap((f) => (f ? [fideRatingTypeForTimeControl(f)] : [])))];
  return lists.length > 1 ? lists : [];
}
