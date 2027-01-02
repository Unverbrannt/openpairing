// The pairings of a round as PGN (docs/plans/broadcast-local-folder-and-pgn-export.md):
// one game per board, empty while nothing is played, in the form the broadcast
// matches again when moves are added. Pure; PGN is written by chessops.

import { defaultGame, emptyHeaders, makePgn, parsePgn, type Game, type PgnNodeData } from "chessops/pgn";
import type { DecidedTag } from "@/lib/broadcast/result-tag";
import { fileStem } from "./format-files";

export interface PgnPlayer {
  name: string;
  fideId: string | null;
  elo: number | null;
}

export interface PgnExportGame {
  board: number;
  /** Only where the two players have several games in the round. */
  gameNo: number | null;
  white: PgnPlayer;
  black: PgnPlayer;
  /** The official result, else the one the recorded game ends with. */
  result: DecidedTag | null;
  date: Date | null;
  /** As a PGN tag. */
  timeControl: string | null;
  /** A start other than the usual one. */
  startFen: string | null;
  /** The moves recorded so far, as a PGN of any headers. */
  recorded: string | null;
}

export interface PgnExportRound {
  event: string;
  site: string | null;
  round: number;
  games: PgnExportGame[];
}

const pad = (n: number, width = 2): string => String(n).padStart(width, "0");

/** The day of a moment where the tournament is played. */
const dateTag = (d: Date): string => {
  const part = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: "Europe/Berlin", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(d).map((p) => [p.type, p.value]));
  return `${part.year}.${part.month}.${part.day}`;
};

const roundTag = (round: number, gameNo: number | null): string => (gameNo === null ? String(round) : `${round}.${gameNo}`);

/** One line: a line break would end the tag. */
const clean = (text: string): string => text.replace(/\s+/g, " ").trim();

export function gamePgn(round: Omit<PgnExportRound, "games">, game: PgnExportGame): string {
  const recorded: Game<PgnNodeData> | undefined = game.recorded ? parsePgn(game.recorded)[0] : undefined;
  const out = defaultGame<PgnNodeData>(emptyHeaders);
  const set = (key: string, value: string | number | null | undefined) => {
    if (value !== null && value !== undefined && value !== "") out.headers.set(key, clean(String(value)));
  };
  const known = (key: string) => recorded?.headers.get(key);
  const recordedDate = known("Date");
  set("Event", round.event);
  set("Site", round.site ?? "?");
  set("Date", game.date ? dateTag(game.date) : (recordedDate ?? "????.??.??"));
  set("Round", roundTag(round.round, game.gameNo));
  set("Board", game.board);
  set("White", game.white.name);
  set("Black", game.black.name);
  set("Result", game.result ?? "*");
  set("WhiteElo", game.white.elo || null);
  set("BlackElo", game.black.elo || null);
  set("WhiteFideId", game.white.fideId);
  set("BlackFideId", game.black.fideId);
  set("TimeControl", game.timeControl ?? known("TimeControl"));
  const startFen = known("FEN") ?? game.startFen;
  if (startFen) {
    set("Variant", known("Variant") ?? "Chess960");
    set("SetUp", 1);
    set("FEN", startFen);
  }
  if (recorded) {
    out.comments = recorded.comments;
    out.moves = recorded.moves;
  }
  return makePgn(out).trimEnd() + "\n";
}

export const roundPgn = (round: PgnExportRound): string => round.games.map((g) => gamePgn(round, g)).join("\n");

/** "Stadtmeisterschaft_Runde3", with the boards where only some are written. */
export function pgnFileStem(event: string, round: number, boards: readonly number[] | null): string {
  const some = boards === null ? "" : boards.length === 1 ? `_Brett${boards[0]}` : `_Bretter${boards.slice(0, 8).join("-")}${boards.length > 8 ? "-ua" : ""}`;
  return `${fileStem(event)}_Runde${round}${some}`;
}

/** One file per game, in names that sort by board and never repeat. */
export function gameFiles(round: PgnExportRound): { fileName: string; content: string }[] {
  const width = Math.max(2, ...round.games.map((g) => String(g.board).length));
  const used = new Map<string, number>();
  return round.games.map((g) => {
    const stem = `${pgnFileStem(round.event, round.round, null)}_Brett${pad(g.board, width)}${g.gameNo === null ? "" : `_Partie${g.gameNo}`}`;
    const nth = (used.get(stem) ?? 0) + 1;
    used.set(stem, nth);
    return { fileName: `${stem}${nth > 1 ? `_${nth}` : ""}.pgn`, content: gamePgn(round, g) };
  });
}
