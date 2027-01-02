// How the pieces get from one position to the next. Only the two positions are
// compared, so castling (also in Chess960), captures, en passant, promotions
// and a step back all need no rule of their own. Pure, client-safe.

/** One piece gliding from `from` to `to`. */
export interface Slide {
  from: string;
  to: string;
}

const MOVE_MS = 200;
const FAST_MS = 120;
/** More moves than this at once are not played one by one. */
export const MAX_STEPS = 6;
/** Positions a reader sends along with the current one, so that a late viewer can play them. */
export const TRAIL_LENGTH = MAX_STEPS + 1;

/** Square → piece letter of a FEN's placement; wrong rows are read as far as they go. */
export function piecesOf(fen: string): Map<string, string> {
  const pieces = new Map<string, string>();
  const rows = (fen.trim().split(/\s+/)[0] ?? "").split("/").slice(0, 8);
  rows.forEach((row, r) => {
    let file = 0;
    for (const ch of row) {
      if (file >= 8) break;
      if (/\d/.test(ch)) {
        file += Number(ch);
        continue;
      }
      pieces.set(`${String.fromCharCode(97 + file)}${8 - r}`, ch);
      file += 1;
    }
  });
  return pieces;
}

const isPawn = (piece: string) => piece.toLowerCase() === "p";
const sameSide = (a: string, b: string) => (a === a.toUpperCase()) === (b === b.toUpperCase());
/** The pawn that became this piece, or the piece that was this pawn (a step back). */
const promoted = (a: string, b: string, from: string, to: string) =>
  sameSide(a, b) && isPawn(a) !== isPawn(b) && /[18]$/.test(isPawn(a) ? to : from) && Math.abs(from.charCodeAt(0) - to.charCodeAt(0)) <= 1 && Math.abs(Number(from[1]) - Number(to[1])) === 1;

/** The gliding pieces of one move; null when the positions are not one move apart. */
export function slidesBetween(before: string, after: string): Slide[] | null {
  const [a, b] = [piecesOf(before), piecesOf(after)];
  const gone = [...a].filter(([sq, p]) => b.get(sq) !== p);
  const come = [...b].filter(([sq, p]) => a.get(sq) !== p);
  if (come.length === 0 || come.length > 2 || gone.length > 3) return null;
  const slides: Slide[] = [];
  const used = new Set<string>();
  for (const [to, piece] of come) {
    const free = gone.filter(([sq]) => !used.has(sq));
    const source = free.find(([, p]) => p === piece) ?? free.find(([sq, p]) => promoted(p, piece, sq, to));
    if (!source) continue;
    used.add(source[0]);
    slides.push({ from: source[0], to });
  }
  return slides.length > 0 ? slides : null;
}

/** What one board shows: `shown` now, `next` after it, one move at a time. */
export interface BoardMotion {
  target: string;
  shown: string;
  slides: Slide[];
  ms: number;
  next: readonly string[];
}

export const stillAt = (fen: string): BoardMotion => ({ target: fen, shown: fen, slides: [], ms: 0, next: [] });

/** Placement and side to move: the counters behind them may differ between writers. */
const key = (fen: string) => fen.trim().split(/\s+/).slice(0, 2).join(" ");

function play(shown: string, steps: readonly string[]): BoardMotion {
  const [first, ...next] = steps;
  return { target: steps[steps.length - 1], shown: first, slides: slidesBetween(shown, first) ?? [], ms: steps.length > 1 ? FAST_MS : MOVE_MS, next };
}

/**
 * The position `fen` arrived. `trail` are the last positions up to it: with
 * them several moves are played one after the other. Too many, a correction or
 * a takeback: the board shows `fen` at once.
 */
export function moveOn(at: BoardMotion, fen: string, trail: readonly string[] = []): BoardMotion {
  if (key(fen) === key(at.target)) return { ...at, target: fen, ...(at.next.length === 0 ? { shown: fen } : { next: [...at.next.slice(0, -1), fen] }) };
  const from = trail.findLastIndex((f) => key(f) === key(at.target));
  const behind = from < 0 ? [] : trail.slice(from + 1);
  const upTo = behind.findIndex((f) => key(f) === key(fen));
  const path = from >= 0 && upTo >= 0 ? [...behind.slice(0, upTo), fen] : slidesBetween(at.target, fen) ? [fen] : null;
  const steps = path && [...at.next, ...path];
  return steps && steps.length <= MAX_STEPS ? play(at.shown, steps) : stillAt(fen);
}

/** The next of the moves waiting. */
export const stepOn = (at: BoardMotion): BoardMotion => (at.next.length === 0 ? at : { ...play(at.shown, at.next), ms: FAST_MS });
