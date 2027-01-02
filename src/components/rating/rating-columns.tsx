import type { ReactNode } from "react";
import { FIDE_LIST_NAME, type UsedRatings } from "@/lib/rating-lists/used-rating";
import { RatingMark } from "./rating-mark";

interface Look {
  used: UsedRatings;
  className?: string;
  style?: React.CSSProperties;
}

/** The rating column's heading; in a tournament of several formats one heading per FIDE list. */
export function RatingHeads({ used, label, className }: Look & { label: string }) {
  if (used.formats.length === 0) return <th className={className}>{label}</th>;
  return used.formats.map((list) => (
    <th key={list} className={className}>
      {FIDE_LIST_NAME[list]}
    </th>
  ));
}

/** A player's cells under `RatingHeads`. `children`: what stands beside the one number. */
export function RatingCells({ used, id, rating, className, style, children }: Look & { id: string; rating: number; children?: ReactNode }) {
  if (used.formats.length > 0) {
    return used.formats.map((list) => (
      <td key={list} className={className} style={style}>
        {used.listRating(id, list) || "—"}
      </td>
    ));
  }
  return (
    <td className={className} style={style}>
      {rating}
      <RatingMark from={used.mark(id)} />
      {children}
    </td>
  );
}
