// When a broadcast game is over. Pure.
//
// It ends with the result of its PGN (its tag, mate or stalemate on the board:
// parse.ts) or with the one entered for the pairing — never because nothing
// arrives. A result taken back makes it live again, also while the PGN still
// names one: that one was answered already.

export interface EndFacts {
  /** The result of the PGN. */
  resultTag: string | null;
  /** The result entered for the pairing. */
  officialTag: string | null;
  /** The PGN's result that stood when a result was entered. */
  answeredTag: string | null;
}

export const isOver = (g: EndFacts): boolean => g.officialTag !== null || (g.resultTag !== null && g.resultTag !== g.answeredTag);

/** What `answeredTag` becomes: the PGN's result once one is entered; forgotten when the PGN takes its own back. */
export const nextAnsweredTag = (g: EndFacts): string | null => (g.resultTag === null ? null : g.officialTag !== null ? g.resultTag : g.answeredTag);

/** The result to show: the one entered, else the PGN's once the game is over. */
export const shownResult = (g: { status: string; resultTag: string | null; officialTag?: string | null }): string | null =>
  g.officialTag ?? (g.status === "LIVE" ? null : g.resultTag);

/** The entered result and the PGN's are not the same. */
export const contradicts = (g: { resultTag: string | null; officialTag: string | null }): boolean => g.resultTag !== null && g.officialTag !== null && g.resultTag !== g.officialTag;

/** The moment a game ended, kept while it stays over. */
export const endOf = (over: boolean, endedAt: Date | null | undefined, now: Date): Date | null => (over ? (endedAt ?? now) : null);

/** The PGN names another result than mate or stalemate on its board. */
export const RESULT_AGAINST_BOARD = "result-against-board";
