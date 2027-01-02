import { RATING_SHORT, type RatingSource } from "@/lib/rating-lists/used-rating";

const FULL: Record<RatingSource, string> = { FIDE_STANDARD: "FIDE Standard", FIDE_RAPID: "FIDE Rapid", FIDE_BLITZ: "FIDE Blitz", NATIONAL: "DWZ / national" };

/** Beside a number that is not from the list the column is named after. */
export function RatingMark({ from }: { from: RatingSource | null | undefined }) {
  if (!from) return null;
  return (
    <abbr data-testid="rating-mark" title={FULL[from]} style={{ marginInlineStart: "0.3em", fontSize: "0.72em", textDecoration: "none", opacity: 0.75 }}>
      {RATING_SHORT[from]}
    </abbr>
  );
}
