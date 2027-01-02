"use client";

import { useTranslations } from "next-intl";
import { RESULT_AGAINST_BOARD } from "@/lib/broadcast/outcome";
import type { UnmatchedReason } from "@/lib/broadcast/types";

const REASONS = {
  "no-board-or-names": "reasonNoBoardOrNames",
  "no-candidate": "reasonNoCandidate",
  "ambiguous-names": "reasonAmbiguousNames",
  "board-name-conflict": "reasonBoardNameConflict",
  "colors-reversed": "reasonColoursReversed",
  "duplicate-venue-board": "reasonDuplicateBoard",
  "pairing-already-matched": "reasonAlreadyMatched",
} as const satisfies Record<UnmatchedReason, string>;

/** Why a game is not matched, or what is wrong with its moves, in the reader's language. */
export function useGameProblem(): (stored: string) => string {
  const t = useTranslations("broadcastFolder");
  const one = (problem: string): string => {
    const code = problem.replace(/^unmatched: /, "");
    if (code in REASONS) return t(REASONS[code as UnmatchedReason]);
    if (code === RESULT_AGAINST_BOARD) return t("problemResultAgainstBoard");
    if (code === "chess960-sp-mismatch") return t("problemChess960");
    const illegal = problem.match(/^illegal move at ply (\d+): (.+)$/);
    if (problem.startsWith("invalid starting position")) return t("problemStartPosition");
    return illegal ? t("problemIllegalMove", { move: illegal[2], number: Math.ceil(Number(illegal[1]) / 2) }) : problem;
  };
  return (stored) => stored.split("; ").map(one).join(" ");
}
