// PGN result tags and the app's results. Pure, client-safe.

import type { GameResult } from "@/generated/prisma/client";

export type DecidedTag = "1-0" | "0-1" | "1/2-1/2";

const TAGS: Partial<Record<GameResult, DecidedTag>> = {
  WHITE_WIN: "1-0",
  WHITE_WIN_FORFEIT: "1-0",
  BLACK_WIN: "0-1",
  BLACK_WIN_FORFEIT: "0-1",
  DRAW: "1/2-1/2",
  DRAW_FORFEIT: "1/2-1/2",
};

/** The PGN tag of a result; null for an open game and for one both lost (PGN has no tag for it). */
export const tagOfResult = (result: GameResult): DecidedTag | null => TAGS[result] ?? null;

export const GAME_RESULT_OF_TAG: Record<string, "WHITE_WIN" | "BLACK_WIN" | "DRAW"> = {
  "1-0": "WHITE_WIN",
  "0-1": "BLACK_WIN",
  "1/2-1/2": "DRAW",
};
