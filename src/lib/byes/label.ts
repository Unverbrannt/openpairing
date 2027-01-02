/** What stands in place of the opponent: "Freilos (½)" when asked for, "spielfrei" for the odd player. Pure, client-safe. */
import { byePointsOf, isRequestedBye, POINTS_TEXT } from "./rules";

export interface ByeWords {
  /** `byes.label` with its points. */
  requested: (points: string) => string;
  /** The word for the odd player's bye. */
  allocated: string;
}

export function byeLabel(row: { result: string; byeRequested?: boolean | null }, words: ByeWords): string {
  const points = byePointsOf(row.result);
  if (points === null || !isRequestedBye(row)) return points === null || points === 1 ? words.allocated : `${words.allocated} (${POINTS_TEXT[points]})`;
  return words.requested(POINTS_TEXT[points]);
}
