/** The pairing list of the notice board (docs/plans/hall-print-and-projector.md): shape and sorting. Pure. */
export interface PrintEntrant {
  name: string;
  /** Points before the round; null = the system has none (knockout). */
  points: number | null;
}
export interface PrintBye {
  result: string;
  byeRequested?: boolean;
}
export interface PrintPairing {
  board: number;
  white: PrintEntrant;
  black: PrintEntrant | null;
  /** What kind of bye, without an opponent. */
  bye?: PrintBye;
}
export interface PrintPairingGroup {
  name: string | null;
  pairings: PrintPairing[];
}

/** By board, byes last. */
export function byBoard(pairings: readonly PrintPairing[]): PrintPairing[] {
  return [...pairings].sort((a, b) => Number(a.black === null) - Number(b.black === null) || a.board - b.board);
}

export interface PrintPlayerLine {
  name: string;
  points: number | null;
  board: number;
  colour: "WHITE" | "BLACK";
  /** Null: a bye. */
  opponent: PrintEntrant | null;
  bye?: PrintBye;
}

/** One line per player (or team) in alphabetical order over all groups, byes last. */
export function byName(groups: readonly PrintPairingGroup[], locale: string): PrintPlayerLine[] {
  const lines = groups.flatMap((g) =>
    g.pairings.flatMap(({ board, white, black, bye }): PrintPlayerLine[] => [
      { ...white, board, colour: "WHITE", opponent: black, ...(bye ? { bye } : {}) },
      ...(black ? [{ ...black, board, colour: "BLACK" as const, opponent: white }] : []),
    ]),
  );
  const compare = new Intl.Collator(locale).compare;
  return lines.sort((a, b) => Number(a.opponent === null) - Number(b.opponent === null) || compare(a.name, b.name) || a.board - b.board);
}
