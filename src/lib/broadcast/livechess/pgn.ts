// A game as LiveChess's `livegame` feed tells it, written as PGN, so that
// every chess rule stays in `parse.ts`. Client-safe.

import { BOARD_STATE_TAG, type BoardState } from "../phase";
import { spToFen, STANDARD_SP } from "@/lib/chess960";

interface LivePlayer {
  fname?: string | null;
  mname?: string | null;
  lname?: string | null;
  fideid?: string | number | null;
}

/** A pairing of `round`. */
export interface LivePairing {
  uuid?: string;
  /** The board, from 1. */
  nr?: number;
  white?: LivePlayer | null;
  black?: LivePlayer | null;
  result?: string | null;
  /** The game runs at LiveChess. */
  live?: boolean | null;
}

export interface LiveGameMessage extends LivePairing {
  chess960?: number | null;
  /** "e4", or with the seconds left and used: "e4 5396+12". */
  moves?: (string | null)[] | null;
}

const RESULTS: Record<string, string> = {
  "1-0": "1-0", WHITEWIN: "1-0", WHITEFORFAIT: "1-0",
  "0-1": "0-1", BLACKWIN: "0-1", BLACKFORFAIT: "0-1",
  "1/2-1/2": "1/2-1/2", DRAW: "1/2-1/2",
};

const nameOf = (p: LivePlayer | null | undefined): string => {
  const first = [p?.fname, p?.mname].map((n) => n?.trim()).filter(Boolean).join(" ");
  return [p?.lname?.trim(), first].filter(Boolean).join(", ");
};

function clock(seconds: number): string {
  const two = (n: number) => String(n).padStart(2, "0");
  return `${Math.floor(seconds / 3600)}:${two(Math.floor((seconds % 3600) / 60))}:${two(seconds % 60)}`;
}

/** The same tags as the web service's file ("Round 1.3" = board 3), so both addresses name one game alike. */
export function livegamePgn(event: string, round: number, pairing: LivePairing, game: LiveGameMessage | undefined, board: BoardState | null = null): string {
  const result = RESULTS[game?.result ?? pairing.result ?? ""] ?? "*";
  const tags: [string, string][] = [["Event", event], ["Round", pairing.nr ? `${round}.${pairing.nr}` : `${round}`]];
  for (const [side, player] of [["White", pairing.white], ["Black", pairing.black]] as const) {
    tags.push([side, nameOf(player)]);
    if (player?.fideid) tags.push([`${side}FideId`, String(player.fideid)]);
  }
  tags.push(["Result", result]);
  if (board) tags.push([BOARD_STATE_TAG, board]);
  const sp = game?.chess960;
  if (typeof sp === "number" && Number.isInteger(sp) && sp >= 0 && sp < 960 && sp !== STANDARD_SP) {
    tags.push(["Variant", "Chess960"], ["SetUp", "1"], ["FEN", spToFen(sp)]);
  }
  const moves: string[] = [];
  for (const [i, move] of (game?.moves ?? []).entries()) {
    const [san, time] = move?.trim().split(" ") ?? [];
    if (!san) break;
    if (i % 2 === 0) moves.push(`${i / 2 + 1}.`);
    moves.push(san);
    const seconds = Number.parseInt(time ?? "", 10);
    if (seconds >= 0) moves.push(`{[%clk ${clock(seconds)}]}`);
  }
  const text = (value: string) => value.replace(/["\\]/g, "\\$&");
  return `${tags.map(([k, v]) => `[${k} "${text(v)}"]`).join("\n")}\n\n${[...moves, result].join(" ")}\n`;
}
