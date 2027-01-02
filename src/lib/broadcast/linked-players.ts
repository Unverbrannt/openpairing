// Who has White and Black in a linked game. The pairing names the players; the
// colours are those of the moves: an encounter's even games are played the
// other way round, and so is a game the arbiter linked although its colours
// are changed over. Pure, client-safe; reads only the tags of the PGN.

import { isPairedColour } from "@/lib/encounter/single-games";
import { coloursReversed } from "./match";
import { extractPgnTag } from "./pgn-tags";

interface Person {
  name: string;
  fideId: string | null;
}
interface Seats<P> {
  whitePlayer?: P | null;
  blackPlayer?: P | null;
}

/** A game linked although its colours are the other way round: its result is read from the other side. */
export function isReversed(pgn: string, pairing: Seats<Person>): boolean {
  const { whitePlayer: white, blackPlayer: black } = pairing;
  if (!white || !black) return false;
  const [whiteFideId, blackFideId] = [extractPgnTag(pgn, "WhiteFideId"), extractPgnTag(pgn, "BlackFideId")];
  const game = {
    tags: { ...(whiteFideId ? { WhiteFideId: whiteFideId } : {}), ...(blackFideId ? { BlackFideId: blackFideId } : {}) },
    whiteName: extractPgnTag(pgn, "White"),
    blackName: extractPgnTag(pgn, "Black"),
  };
  return coloursReversed(game, { whiteName: white.name, blackName: black.name, whiteFideId: white.fideId ?? undefined, blackFideId: black.fideId ?? undefined });
}

/** The players as they sit at the board of this game; null while it is unmatched. */
export function linkedPlayers<P extends Person>(row: {
  pgn: string;
  gameNo?: number;
  pairing?: Seats<P> | null;
  boardPairing?: Seats<P> | null;
}): { white: P | null; black: P | null; /** The row's White has Black here. */ changedOver: boolean } | null {
  const pairing = row.pairing ?? row.boardPairing;
  if (!pairing?.whitePlayer) return null;
  const even = !isPairedColour(row.gameNo ?? 1);
  const [white, black] = even ? [pairing.blackPlayer ?? null, pairing.whitePlayer] : [pairing.whitePlayer, pairing.blackPlayer ?? null];
  const turned = isReversed(row.pgn, { whitePlayer: white, blackPlayer: black });
  return { white: turned ? black : white, black: turned ? white : black, changedOver: even !== turned };
}

/** The names a list shows, falling back to the PGN's own. */
export function shownNames(row: Parameters<typeof linkedPlayers<Person>>[0]): { whiteName: string; blackName: string } {
  const seats = linkedPlayers(row);
  return {
    whiteName: seats?.white?.name ?? extractPgnTag(row.pgn, "White") ?? "?",
    blackName: seats?.black?.name ?? extractPgnTag(row.pgn, "Black") ?? "?",
  };
}
