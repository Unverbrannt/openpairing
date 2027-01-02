// Which running games have lost their DGT board. LiveChess lists its boards
// (`eboards`) without saying whose game stands on which one; so a game is
// called cut off only when fewer boards answer than games run, and then the
// ones whose position stands on none of them. Pure.

export interface EBoard {
  state?: string | null;
  /** The placement on it, as in a FEN. */
  board?: string | null;
}

const squares = (placement: string): string => placement.split(" ")[0].replace(/\//g, "").replace(/\d/g, (d) => ".".repeat(Number(d)));

/** The squares that differ, whichever way round the board lies. */
function distance(a: string, b: string): number {
  const [x, y] = [squares(a), squares(b)];
  if (x.length !== 64 || y.length !== 64) return 64;
  let straight = 0;
  let turned = 0;
  for (let i = 0; i < 64; i++) {
    if (x[i] !== y[i]) straight++;
    if (x[i] !== y[63 - i]) turned++;
  }
  return Math.min(straight, turned);
}

/** The ids of the games without a board; `positions` of the running games only. */
export function gamesWithoutBoard(boards: readonly EBoard[] | null, positions: ReadonlyMap<string, () => string>): Set<string> {
  // No board known at all: the games come from elsewhere, nothing to say.
  if (!boards || boards.length === 0 || positions.size === 0) return new Set();
  const connected = boards.filter((b) => b.state !== "INACTIVE");
  const missing = positions.size - connected.length;
  if (missing <= 0) return new Set();
  if (connected.length === 0) return new Set(positions.keys());
  const far = [...positions].map(([id, fen]) => ({ id, d: Math.min(...connected.map((b) => distance(b.board ?? "", fen()))) }));
  return new Set(far.sort((a, b) => b.d - a.d).slice(0, missing).map((g) => g.id));
}
