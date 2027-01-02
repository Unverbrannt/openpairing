/**
 * What the moves of one game say: read once from its PGN and kept
 * (`facts-store.ts`). Definitions for readers: docs/statistics.md. Pure.
 * A change to what is read here needs a new FACTS_VERSION.
 */
import { attacks, kingAttacks } from "chessops/attacks";
import { castlingSide, normalizeMove, type Position } from "chessops/chess";
import { makeFen } from "chessops/fen";
import { parseComment, parsePgn, startingPosition } from "chessops/pgn";
import { makeSanAndPlay, parseSan } from "chessops/san";
import { isNormal, type Color, type Role } from "chessops/types";
import { opposite, squareRank } from "chessops/util";
import { openingAt } from "./openings";

export const FACTS_VERSION = 1;
export const ROLES = ["pawn", "knight", "bishop", "rook", "queen", "king"] as const satisfies readonly Role[];
export const ENDGAME_TYPES = ["pawns", "minor", "rooks", "rooksMinor", "queens", "queensPieces"] as const;
export type EndgameType = (typeof ENDGAME_TYPES)[number];
type Sides<T> = { white: T; black: T };

export interface GameFacts {
  plies: number;
  /** Full moves. */
  moves: number;
  eco: string | null;
  /** "Sicilian Defense: Najdorf Variation". */
  opening: string | null;
  /** The first two moves. */
  first: string | null;
  reply: string | null;
  castled: Sides<"short" | "long" | null>;
  /** Moves of each kind of piece, in the order of ROLES (castling: the king). */
  pieces: Sides<number[]>;
  /** How often a piece went to a square, a1 first. */
  squares: Sides<number[]>;
  /** What each side took, in the order of ROLES. */
  taken: Sides<number[]>;
  checks: Sides<number>;
  /** What the pawns became. */
  promoted: Sides<Role[]>;
  end: "mate" | "stalemate" | null;
  matePiece: Role | null;
  smothered: boolean;
  phase: "opening" | "middlegame" | "endgame";
  endgame: EndgameType | null;
  endgamePlies: number;
  /** The ply after which both queens were gone. */
  queensOff: number | null;
  /** Behind by more than a pawn for at least five moves. */
  behind: Sides<boolean>;
  /** The king's moves, castling aside. */
  kingWalk: Sides<number>;
  enPassant: Sides<number>;
  doubleChecks: Sides<number>;
  /** Seconds left after each own move; null without clock times. */
  clocks: Sides<(number | null)[]> | null;
  /** Seconds added per move, where the PGN says it. */
  increment: number | null;
  /** The last position. */
  fen: string;
}

/** "40/5400+30:1800+30" → 30; "5400" → 0; null where it is not said, or differs. */
export function incrementOf(timeControl: string | null | undefined): number | null {
  const parts = (timeControl ?? "").split(":").map((p) => p.trim().match(/^(?:\d+\/)?\d+(?:\+(\d+))?$/));
  const all = parts.map((m) => (m ? Number(m[1] ?? 0) : null));
  return all.every((n) => n === all[0]) ? all[0] : null;
}

const VALUE: Record<Role, number> = { pawn: 1, knight: 3, bishop: 3, rook: 5, queen: 9, king: 0 };
/** At most this many queens, rooks, bishops and knights on the board: an endgame. */
export const ENDGAME_PIECES = 6;
export const MIDDLEGAME_PIECES = 10;
/** Fewer of a side's pieces than this on its first rank: the opening is over. */
export const DEVELOPED_BELOW = 4;
export const BEHIND_POINTS = 2;
export const BEHIND_PLIES = 10;

const material = (pos: Position, c: Color) => ROLES.reduce((n, r) => n + VALUE[r] * pos.board.pieces(c, r).size(), 0);
const heavy = (pos: Position) => pos.board.occupied.diff(pos.board.pawn).diff(pos.board.king);

function endgameOf(pos: Position): EndgameType {
  const [queens, rooks, minors] = [pos.board.queen.nonEmpty(), pos.board.rook.nonEmpty(), pos.board.bishop.union(pos.board.knight).nonEmpty()];
  if (queens) return rooks || minors ? "queensPieces" : "queens";
  if (rooks) return minors ? "rooksMinor" : "rooks";
  return minors ? "minor" : "pawns";
}

function openingIsOver(pos: Position): boolean {
  if (heavy(pos).size() <= MIDDLEGAME_PIECES) return true;
  return (["white", "black"] as const).some((c) => {
    let home = 0;
    for (const s of pos.board[c].diff(pos.board.pawn)) if (squareRank(s) === (c === "white" ? 0 : 7)) home++;
    return home < DEVELOPED_BELOW;
  });
}

/** Null: no game, or no legal move in it. */
export function readGameFacts(pgn: string): GameFacts | null {
  const game = parsePgn(pgn)[0];
  if (!game) return null;
  const start = startingPosition(game.headers);
  if (start.isErr) return null;
  const pos = start.value;
  const both = <T>(make: () => T): Sides<T> => ({ white: make(), black: make() });
  const f: GameFacts = {
    plies: 0, moves: 0, eco: null, opening: null, first: null, reply: null,
    castled: both(() => null), pieces: both(() => ROLES.map(() => 0)), squares: both(() => Array<number>(64).fill(0)), taken: both(() => ROLES.map(() => 0)),
    checks: both(() => 0), promoted: both(() => []), end: null, matePiece: null, smothered: false,
    phase: "opening", endgame: null, endgamePlies: 0, queensOff: null, behind: both(() => false), kingWalk: both(() => 0), enPassant: both(() => 0), doubleChecks: both(() => 0),
    clocks: both(() => []), increment: incrementOf(game.headers.get("TimeControl")), fen: "",
  };
  const standard = !game.headers.get("FEN");
  const down = { white: 0, black: 0 };
  const endgames = new Map<EndgameType, number>();
  let lastRole: Role = "pawn";
  for (const node of game.moves.mainline()) {
    const parsed = parseSan(pos, node.san);
    if (!parsed || !isNormal(parsed)) break;
    const me = pos.turn;
    const move = normalizeMove(pos, parsed);
    if (!isNormal(move)) break;
    const role = pos.board.getRole(move.from)!;
    const side = castlingSide(pos, move);
    const passant = role === "pawn" && move.to === pos.epSquare;
    const target = side ? undefined : passant ? "pawn" : pos.board.getRole(move.to);
    const san = makeSanAndPlay(pos, move);
    f.plies++;
    if (f.plies === 1) f.first = san;
    if (f.plies === 2) f.reply = san;
    f.pieces[me][ROLES.indexOf(role)]++;
    // Castling goes to the king's square.
    f.squares[me][side ? pos.board.kingOf(me)! : move.to]++;
    if (side) f.castled[me] = side === "h" ? "short" : "long";
    else if (role === "king") f.kingWalk[me]++;
    if (target) f.taken[me][ROLES.indexOf(target)]++;
    if (passant) f.enPassant[me]++;
    if (move.promotion) f.promoted[me].push(move.promotion);
    lastRole = move.promotion ?? role;
    const checkers = pos.ctx().checkers.size();
    if (checkers > 0) f.checks[me]++;
    if (checkers > 1) f.doubleChecks[me]++;

    if (standard) {
      const name = openingAt(makeFen(pos.toSetup()));
      if (name) [f.eco, f.opening] = [name.eco, name.name];
    }
    if (f.queensOff === null && pos.board.queen.isEmpty()) f.queensOff = f.plies;
    const gap = material(pos, "white") - material(pos, "black");
    down.white = gap <= -BEHIND_POINTS ? down.white + 1 : 0;
    down.black = gap >= BEHIND_POINTS ? down.black + 1 : 0;
    for (const c of ["white", "black"] as const) if (down[c] >= BEHIND_PLIES) f.behind[c] = true;
    if (heavy(pos).size() <= ENDGAME_PIECES) {
      f.phase = "endgame";
      f.endgamePlies++;
      const type = endgameOf(pos);
      endgames.set(type, (endgames.get(type) ?? 0) + 1);
    } else if (f.phase === "opening" && openingIsOver(pos)) f.phase = "middlegame";
    const clock = (node.comments ?? []).map((c) => parseComment(c).clock).find((c) => c !== undefined);
    f.clocks![me].push(clock ?? null);
  }
  if (f.plies === 0) return null;
  f.moves = Math.ceil(f.plies / 2);
  f.endgame = [...endgames].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
  f.fen = makeFen(pos.toSetup());
  if (pos.isCheckmate()) {
    f.end = "mate";
    f.matePiece = lastRole;
    const loser = pos.turn;
    const king = pos.board.kingOf(loser)!;
    f.smothered = lastRole === "knight" && kingAttacks(king).diff(pos.board[loser]).isEmpty();
    // The piece that gives the check, where the one that moved only opened the line.
    const [checker, more] = pos.ctx().checkers;
    if (more === undefined && checker !== undefined) {
      const giver = pos.board.getRole(checker)!;
      if (attacks({ role: giver, color: opposite(loser) }, checker, pos.board.occupied).has(king)) f.matePiece = giver;
      f.smothered = giver === "knight" && kingAttacks(king).diff(pos.board[loser]).isEmpty();
    }
  } else if (pos.isStalemate()) f.end = "stalemate";
  if ([...f.clocks!.white, ...f.clocks!.black].every((c) => c === null)) f.clocks = null;
  return f;
}
