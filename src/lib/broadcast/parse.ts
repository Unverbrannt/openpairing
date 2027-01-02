// Multi-game PGN parsing on top of chessops (no hand-rolled chess logic).
// chessops tolerates arbitrary garbage tokens; we replay the mainline to keep
// only legal moves, extract %clk clocks, and drop a truncated tail game that
// a mid-write fetch can produce.

import { BOARD_STATE_TAG, boardStateOf } from "./phase";
import { RESULT_AGAINST_BOARD } from "./outcome";
import { makeFen } from "chessops/fen";
import {
  emptyHeaders,
  makePgn,
  parseComment,
  parsePgn,
  startingPosition,
  type Game,
  type PgnNodeData,
} from "chessops/pgn";
import { makeSanAndPlay, parseSan } from "chessops/san";
import { fenToSp, STANDARD_SP } from "@/lib/chess960/scharnagl";
import type { ParsedGame } from "./types";

/** Mate or stalemate on the board; null while the game can go on. */
function boardResult(pos: { isCheckmate(): boolean; isStalemate(): boolean; turn: "white" | "black" }): ParsedGame["resultTag"] {
  if (pos.isCheckmate()) return pos.turn === "white" ? "0-1" : "1-0";
  return pos.isStalemate() ? "1/2-1/2" : null;
}

export { RESULT_AGAINST_BOARD };

const RESULT_TAGS = new Set(["1-0", "0-1", "1/2-1/2"]);

/**
 * Parse a (possibly multi-game) PGN text into normalized ParsedGame entries.
 *
 * - A complete game's movetext always ends with a termination token (every
 *   live-PGN producer — DGT LiveChess, LiveChess Cloud, Lichess — writes "*"
 *   for ongoing games). When the raw text does not end on one, the fetch cut
 *   the file mid-write and only the tail game is dropped.
 * - An illegal/unparseable mainline move truncates the move list there and
 *   sets `error` (surfaced as lastError in the arbiter UI) instead of
 *   discarding the game.
 */
export function parseMultiGamePgn(text: string): ParsedGame[] {
  const games = parsePgn(text, emptyHeaders);
  if (games.length > 0 && !endsWithTerminationToken(text)) games.pop();
  return games.map(normalizeGame);
}

const TERMINATION_TOKENS = new Set(["1-0", "0-1", "1/2-1/2", "*"]);

/** Whether the text ends the way every finished write does: with a result or "*". */
export function endsWithTerminationToken(text: string): boolean {
  const tokens = text.trimEnd().split(/\s+/);
  return TERMINATION_TOKENS.has(tokens[tokens.length - 1] ?? "");
}

function normalizeGame(game: Game<PgnNodeData>): ParsedGame {
  const tags: Record<string, string> = {};
  // Said by our own LiveChess reader, not part of the game.
  const boardState = boardStateOf(game.headers.get(BOARD_STATE_TAG));
  game.headers.delete(BOARD_STATE_TAG);
  for (const [key, value] of game.headers) tags[key] = value;

  let error: string | null = null;

  const start = startingPosition(game.headers);
  if (start.isErr) {
    return {
      tags,
      venueBoard: parseVenueBoard(tags),
      whiteName: tags["White"] ?? null,
      blackName: tags["Black"] ?? null,
      resultTag: parseResultTag(tags["Result"]),
      sanMoves: [],
      moveCount: 0,
      startFen: "",
      currentFen: "",
      chess960Sp: null,
      whiteClockSec: null,
      blackClockSec: null,
      pgn: makePgn(game),
      boardState,
      error: `invalid starting position: ${start.error.message}`,
    };
  }

  const pos = start.value;
  const startFen = makeFen(pos.toSetup());

  const sanMoves: string[] = [];
  let whiteClockSec: number | null = null;
  let blackClockSec: number | null = null;

  for (const node of game.moves.mainline()) {
    const move = parseSan(pos, node.san);
    if (!move) {
      error = `illegal move at ply ${sanMoves.length + 1}: ${node.san}`;
      break;
    }
    const whiteJustMoved = pos.turn === "white";
    sanMoves.push(makeSanAndPlay(pos, move));

    for (const comment of node.comments ?? []) {
      const clock = parseComment(comment).clock;
      if (clock === undefined) continue;
      if (whiteJustMoved) whiteClockSec = clock;
      else blackClockSec = clock;
    }
  }

  // A move list that breaks off says nothing about the end.
  const onBoard = error === null ? boardResult(pos) : null;
  const named = parseResultTag(tags["Result"]);
  if (onBoard !== null && named !== null && onBoard !== named) error = RESULT_AGAINST_BOARD;

  return {
    tags,
    venueBoard: parseVenueBoard(tags),
    whiteName: tags["White"] ?? null,
    blackName: tags["Black"] ?? null,
    resultTag: named ?? onBoard,
    sanMoves,
    moveCount: sanMoves.length,
    startFen,
    currentFen: makeFen(pos.toSetup()),
    chess960Sp: tags["FEN"] ? fenToSp(tags["FEN"]) : STANDARD_SP,
    whiteClockSec,
    blackClockSec,
    pgn: makePgn(game),
    boardState,
    error,
  };
}

/**
 * Venue board number: `Board` tag (DGT LiveChess), with a fallback to the
 * `Round "R.B"` sub-number convention used by Lichess broadcasts and
 * chess-results.
 */
function parseVenueBoard(tags: Record<string, string>): number | null {
  const board = tags["Board"]?.trim();
  if (board && /^\d+$/.test(board)) {
    const n = Number.parseInt(board, 10);
    return n > 0 ? n : null;
  }
  const roundSub = tags["Round"]?.trim().match(/^\d+\.(\d+)$/);
  if (roundSub) {
    const n = Number.parseInt(roundSub[1], 10);
    return n > 0 ? n : null;
  }
  return null;
}

/**
 * Which game of a match this is: the sub-number of `Round "3.2"` when the
 * board stands in a `Board` tag of its own (the form of the app's own export).
 * Without one the sub-number is the board.
 */
export function gameNumberHint(tags: Record<string, string>): number | null {
  if (!/^\d+$/.test(tags["Board"]?.trim() ?? "")) return null;
  const sub = tags["Round"]?.trim().match(/^\d+\.(\d+)$/)?.[1];
  return sub && Number(sub) > 0 ? Number(sub) : null;
}

function parseResultTag(value: string | undefined): ParsedGame["resultTag"] {
  return value !== undefined && RESULT_TAGS.has(value)
    ? (value as ParsedGame["resultTag"])
    : null;
}
