// Build the matcher's CandidatePairing list from a round, for both shapes:
// individual rounds (Pairing rows; candidate.id = pairingId, `<id>#<n>` for
// game n of an encounter) and team rounds (BoardPairing rows flattened across
// matches; candidate.id = boardPairingId).

import { resolveChess960Sp, type Chess960TournamentFields } from "@/lib/chess960/resolve";
import type { EncounterConfig } from "@/lib/encounter/config";
import { encounterState } from "@/lib/encounter/games";
import { isPairedColour } from "@/lib/encounter/single-games";
import { mirrorResultForColorSwap } from "@/lib/pairing/color-swap";
import type { GameResult } from "@/generated/prisma/client";
import { linkIdOf } from "./linked";
import { tagOfResult } from "./result-tag";
import type { CandidatePairing } from "./types";

export type CandidateLinkKind = "pairing" | "boardPairing";

interface SeatedPlayer {
  id?: string;
  name: string;
  fideId?: string | null;
  ratingNational?: number;
  ratingInternational?: number;
  ratingNationalAtStart?: number | null;
  ratingInternationalAtStart?: number | null;
}

const elosOf = (p: SeatedPlayer | null): number[] => [
  ...new Set([p?.ratingNational, p?.ratingInternational, p?.ratingNationalAtStart, p?.ratingInternationalAtStart].filter((n): n is number => !!n && n > 0)),
];

export interface IndividualPairingRow {
  id: string;
  boardNumber: number;
  result?: string;
  chess960Sp: number | null;
  koMatchNumber?: number | null;
  encounterResults?: unknown;
  whitePlayer: SeatedPlayer;
  blackPlayer: SeatedPlayer | null;
}

export interface TeamPairingRow {
  id: string;
  koMatchNumber?: number | null;
  boardPairings: Array<{
    id: string;
    boardNumber: number;
    result?: string;
    chess960Sp: number | null;
    whitePlayer: SeatedPlayer;
    blackPlayer: SeatedPlayer | null;
  }>;
}

/** The two players of a game, whatever their colours; undefined for a bye. */
function matchKeyOf(white: SeatedPlayer, black: SeatedPlayer | null): string | undefined {
  return white.id && black?.id ? [white.id, black.id].sort().join("|") : undefined;
}

function seats(white: SeatedPlayer, black: SeatedPlayer | null) {
  const matchKey = matchKeyOf(white, black);
  const [whiteElos, blackElos] = [elosOf(white), elosOf(black)];
  return {
    whiteName: white.name,
    blackName: black?.name ?? null,
    ...(white.fideId ? { whiteFideId: white.fideId } : {}),
    ...(black?.fideId ? { blackFideId: black.fideId } : {}),
    ...(whiteElos.length > 0 ? { whiteElos } : {}),
    ...(blackElos.length > 0 ? { blackElos } : {}),
    ...(matchKey ? { matchKey } : {}),
  };
}

const resultFields = (result: string | undefined) =>
  result !== undefined && result !== "NOT_PLAYED" ? { decided: true, resultTag: tagOfResult(result as GameResult) } : {};

/** The game numbers stay only where two players really meet several times in the round. */
function numberedGames(candidates: CandidatePairing[]): CandidatePairing[] {
  const count = new Map<string, number>();
  for (const c of candidates) if (c.matchKey) count.set(c.matchKey, (count.get(c.matchKey) ?? 0) + 1);
  return candidates.map(({ gameNo, ...c }) => (c.matchKey && count.get(c.matchKey)! > 1 ? { ...c, gameNo } : c));
}

export function candidatesFromIndividualRound(
  tournament: Chess960TournamentFields,
  round: { chess960Sp: number | null },
  pairings: IndividualPairingRow[],
  /** The round's encounters (several games in one pairing row); null = ordinary games. */
  encounter: EncounterConfig | null = null,
): CandidatePairing[] {
  return numberedGames(
    pairings.flatMap((p) => {
      const base = { boardNumber: p.boardNumber, chess960Sp: resolveChess960Sp({ tournament, round, game: p }) };
      if (!encounter || !p.blackPlayer) {
        return [{ id: p.id, ...base, ...seats(p.whitePlayer, p.blackPlayer), gameNo: p.koMatchNumber ?? 1, ...resultFields(p.result) }];
      }
      const { whitePlayer, blackPlayer } = p;
      const state = encounterState(p.encounterResults, encounter);
      return state.games.flatMap((stored, i) => {
        if (state.notNeeded[i]) return [];
        const paired = isPairedColour(i + 1);
        return [{
          id: linkIdOf(p.id, i + 1),
          ...base,
          ...(paired ? seats(whitePlayer, blackPlayer) : seats(blackPlayer, whitePlayer)),
          gameNo: i + 1,
          ...resultFields(paired ? stored : mirrorResultForColorSwap(stored)),
        }];
      });
    }),
  );
}

/**
 * Team rounds: venue boards are global 1..N in published match order — a
 * running counter over each match's boards (sorted by board number). When the
 * venue numbers boards differently, the source's offset/manual mapping or the
 * name fallback takes over.
 */
export function candidatesFromTeamRound(
  tournament: Chess960TournamentFields,
  round: { chess960Sp: number | null },
  teamPairings: TeamPairingRow[],
): CandidatePairing[] {
  const out: CandidatePairing[] = [];
  let venueBoard = 0;
  for (const match of teamPairings) {
    const boards = [...match.boardPairings].sort((a, b) => a.boardNumber - b.boardNumber);
    for (const bp of boards) {
      venueBoard += 1;
      out.push({
        id: bp.id,
        boardNumber: venueBoard,
        ...seats(bp.whitePlayer, bp.blackPlayer),
        gameNo: match.koMatchNumber ?? 1,
        chess960Sp: resolveChess960Sp({ tournament, round, game: bp }),
        ...resultFields(bp.result),
      });
    }
  }
  return numberedGames(out);
}
