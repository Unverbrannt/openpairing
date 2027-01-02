// A folder of PGN files, read again and again while software writes into it
// (docs/plans/broadcast-local-folder-and-pgn-export.md). Runs in the arbiter's
// browser: this module decides what a look into the folder means — which games
// are new or changed, and which files are not finished yet. It never forgets a
// game because a file is short, empty, unreadable or gone. Pure but for
// `read()` of the files handed in.

import { BOARD_STATE_TAG } from "./phase";
import { decodeTrfBytes } from "@/lib/trf/decode-text";
import { endsWithTerminationToken, parseMultiGamePgn } from "./parse";
import type { ParsedGame } from "./types";

/** One file as the browser hands it out; only ever read. */
export interface FolderFile {
  name: string;
  size: number;
  lastModified: number;
  read(): Promise<Uint8Array>;
}

export type FileIssue =
  /** Could not be read just now (the software holds it open). */
  | "unreadable"
  | "empty"
  /** Ends in the middle of a game: being written. */
  | "incomplete"
  /** Nothing in it is a game. */
  | "noGames"
  | "tooLarge";

interface FileState {
  size: number;
  lastModified: number;
  /** Read again at the next look, changed or not. */
  retry: boolean;
  issue: FileIssue | null;
  /** The text of an unfinished file: unchanged at the next look, it counts as finished. */
  unfinished: string | null;
}

export interface FolderGame {
  key: string;
  file: string;
  game: ParsedGame;
  /** The PGN to send. */
  pgn: string;
  changedAt: number;
  /** The file has fewer moves than before: the longer state is kept. */
  shorter: boolean;
}

export interface FolderState {
  files: Map<string, FileState>;
  games: Map<string, FolderGame>;
}

/** A single file above this is not a round's games. */
export const FOLDER_FILE_MAX_BYTES = 10 * 1024 * 1024;

export const emptyFolderState = (): FolderState => ({ files: new Map(), games: new Map() });

export const isPgnFile = (name: string): boolean => /\.pgn$/i.test(name) && !name.startsWith(".");

/** The board in a name like "Board_5.pgn" or "Brett 12.pgn", for software that leaves it out of the PGN. */
export function boardOfFileName(name: string): number | null {
  const n = name.match(/(?:board|brett)[-_ ]*0*(\d{1,3})(?!\d)/i)?.[1];
  return n && Number(n) > 0 ? Number(n) : null;
}

/**
 * One look into the folder. Files with the size and time of the last look are
 * not opened. Answers the keys of the games that are new or have changed.
 * `whole`: each text is known to be complete (LiveChess), so a game with fewer
 * moves than before is a move taken back.
 */
export async function scanFolder(state: FolderState, files: readonly FolderFile[], now: number, whole = false): Promise<string[]> {
  const changed = new Set<string>();
  for (const file of files) {
    if (!isPgnFile(file.name)) continue;
    const before = state.files.get(file.name);
    if (before && !before.retry && before.size === file.size && before.lastModified === file.lastModified) continue;
    const known = { size: file.size, lastModified: file.lastModified, unfinished: null };
    const wait = (issue: FileIssue, unfinished: string | null = null) => state.files.set(file.name, { ...known, retry: true, issue, unfinished });

    if (file.size > FOLDER_FILE_MAX_BYTES) {
      state.files.set(file.name, { ...known, retry: false, issue: "tooLarge" });
      continue;
    }
    let text: string;
    try {
      text = decodeTrfBytes(await file.read()).replace(/\0/g, "");
    } catch {
      wait("unreadable");
      continue;
    }
    if (text.trim() === "") {
      wait("empty");
      continue;
    }
    // Some programs put no "*" behind a running game. A file that has not
    // changed since the last look is not being written: its last game counts.
    const finished = endsWithTerminationToken(text);
    const settled = !finished && before?.unfinished === text;
    const games = parseMultiGamePgn(settled ? `${text}\n*` : text).filter((g) => g.moveCount > 0 || g.whiteName || g.blackName);
    if (finished || settled) {
      state.files.set(file.name, { ...known, retry: false, issue: games.length === 0 ? "noGames" : null });
    } else {
      wait("incomplete", text);
    }
    for (const key of takeGames(state, file, games, now, whole)) changed.add(key);
  }
  return [...changed];
}

function takeGames(state: FolderState, file: FolderFile, games: readonly ParsedGame[], now: number, whole: boolean): string[] {
  const seen = new Map<string, number>();
  const changed: string[] = [];
  for (const parsed of games) {
    const game = withBoardOfFile(parsed, file.name);
    const identity = identityOf(game) ?? `file:${file.name}`;
    const nth = (seen.get(identity) ?? 0) + 1;
    seen.set(identity, nth);
    const key = nth > 1 ? `${identity}#${nth}` : identity;
    const old = state.games.get(key);
    if (old) {
      // The same game in another file too (all games and one per board): the longer one counts.
      if (old.file !== file.name && old.game.moveCount >= game.moveCount && !isOtherGame(old.game, game)) continue;
      if (!whole && old.game.moveCount > game.moveCount && !isOtherGame(old.game, game)) {
        old.shorter = true;
        continue;
      }
      if (old.pgn === textOfGame(game)) {
        old.shorter = false;
        continue;
      }
    }
    state.games.set(key, { key, file: file.name, game, pgn: textOfGame(game), changedAt: now, shorter: false });
    changed.push(key);
  }
  return changed;
}

/** The PGN with what was said of its board, which is no tag of the game. */
const textOfGame = (game: ParsedGame): string => (game.boardState ? `[${BOARD_STATE_TAG} "${game.boardState}"]\n${game.pgn}` : game.pgn);

/** Another game between the same two at the same board (the next of a match), not a shorter write of this one. */
function isOtherGame(old: ParsedGame, next: ParsedGame): boolean {
  if (next.error !== null) return false;
  return next.sanMoves.some((san, i) => old.sanMoves[i] !== san);
}

/** Round, board and players: what tells a game from every other, whatever file it is in. */
function identityOf(game: ParsedGame): string | null {
  const { Round = "", Board = "" } = game.tags;
  if (!game.whiteName && !game.blackName && !Board) return null;
  return [Round.trim(), Board.trim(), game.whiteName ?? "", game.blackName ?? ""].join("|");
}

function withBoardOfFile(game: ParsedGame, fileName: string): ParsedGame {
  const board = game.venueBoard === null ? boardOfFileName(fileName) : null;
  if (board === null) return game;
  return { ...game, venueBoard: board, tags: { ...game.tags, Board: String(board) }, pgn: `[Board "${board}"]\n${game.pgn}` };
}

/** A short fingerprint of what was sent (FNV-1a), kept in the browser so that a reload sends only what changed meanwhile. */
export function fingerprint(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
  return `${(h >>> 0).toString(36)}-${text.length}`;
}

/** The games in texts of at most `maxLength` characters each. */
export function batchesOf(games: readonly FolderGame[], maxLength: number): FolderGame[][] {
  const batches: FolderGame[][] = [];
  let size = 0;
  for (const g of games) {
    if (batches.length === 0 || size + g.pgn.length + 2 > maxLength) {
      batches.push([]);
      size = 0;
    }
    batches[batches.length - 1].push(g);
    size += g.pgn.length + 2;
  }
  return batches;
}

export const textOf = (games: readonly FolderGame[]): string => games.map((g) => g.pgn.trim()).join("\n\n") + "\n";

/** In the order an arbiter reads them: round, board, file. */
export function sortedGames(state: FolderState): FolderGame[] {
  const round = (g: FolderGame) => Number.parseInt(g.game.tags["Round"] ?? "", 10) || 0;
  return [...state.games.values()].sort(
    (a, b) => round(a) - round(b) || (a.game.venueBoard ?? 1e6) - (b.game.venueBoard ?? 1e6) || a.key.localeCompare(b.key, "en", { numeric: true }),
  );
}
