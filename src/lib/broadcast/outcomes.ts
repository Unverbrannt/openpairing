// Carries the results entered for the pairings over to their broadcast games:
// a game with a result is over, whoever entered it, and live again once the
// result is taken back. Called after every writer that may change one or the
// other; the loaders call it too, so a writer that does not know of broadcasts
// is caught up with at the next look.

import { db } from "@/lib/db";
import { ENCOUNTER_SELECT, encounterConfigOfRound } from "@/lib/encounter/config";
import { endOf, isOver, nextAnsweredTag } from "./outcome";
import { keepStates } from "./states";
import { resultSuggestion, type ResultEntry } from "./suggestion";

const PERSON = { select: { name: true, fideId: true } } as const;
const PLAYERS = { whitePlayer: PERSON, blackPlayer: PERSON } as const;

/** What the suggestion and the end of a game are judged by; to be spread into a `select`. */
export const OUTCOME_SELECT = {
  id: true, status: true, boardState: true, pgn: true, currentFen: true, moveCount: true, whiteClockSec: true, blackClockSec: true,
  resultTag: true, officialTag: true, answeredTag: true, autoEnteredAt: true, endedAt: true, lastMoveAt: true, stateAt: true, lastError: true, gameNo: true,
  pairingId: true, boardPairingId: true, roundId: true,
  source: { select: { kind: true } },
  pairing: { select: { id: true, result: true, encounterResults: true, ...PLAYERS } },
  boardPairing: { select: { id: true, result: true, ...PLAYERS } },
  round: { select: { id: true, roundNumber: true, pairingSystem: true, koRoundIndex: true, stage: { select: { pairingSystem: true } } } },
} as const;

export interface RecognisedResult {
  gameId: string;
  roundId: string;
  entry: ResultEntry;
}

/** The results the PGNs end with that nobody has entered or taken back yet. */
export interface OutcomeSync {
  changed: number;
  recognised: RecognisedResult[];
}

export async function syncGameOutcomes(tournamentId: string, roundNumber?: number): Promise<OutcomeSync> {
  const games = await db.broadcastGame.findMany({
    where: { round: { tournamentId, ...(roundNumber === undefined ? {} : { roundNumber }) } },
    select: OUTCOME_SELECT,
  });
  if (games.length === 0) return { changed: 0, recognised: [] };
  const tournament = await db.tournament.findUniqueOrThrow({ where: { id: tournamentId }, select: ENCOUNTER_SELECT });
  const recognised: RecognisedResult[] = [];
  let changed = 0;
  for (const game of games) {
    const { round } = game;
    const linked = game.pairing !== null || game.boardPairing !== null;
    const encounter = encounterConfigOfRound(tournament, { pairingSystem: round.pairingSystem, stagePairingSystem: round.stage?.pairingSystem, koRoundIndex: round.koRoundIndex }) !== null;
    const { official, entry } = resultSuggestion({ ...game, encounter });
    const facts = { resultTag: game.resultTag, officialTag: official === "other" ? "0-0" : official, answeredTag: linked ? game.answeredTag : null };
    const answeredTag = nextAnsweredTag(facts);
    // A game played online ends by its own rules (src/lib/online/mirror.ts).
    const over = game.source?.kind === "ONLINE" || !linked ? game.status === "FINISHED" : isOver(facts);
    const status = linked ? (over ? ("FINISHED" as const) : ("LIVE" as const)) : game.status;
    if (entry && over && game.lastError === null) recognised.push({ gameId: game.id, roundId: round.id, entry });

    // Changed or taken back by hand: no longer the broadcast's result.
    const byHand = game.autoEnteredAt !== null && facts.officialTag !== game.officialTag && facts.officialTag !== game.resultTag;
    const visible = facts.officialTag !== game.officialTag || status !== game.status;
    if (!visible && !byHand && answeredTag === game.answeredTag) continue;
    const now = new Date();
    const data = { officialTag: facts.officialTag, answeredTag, status, endedAt: endOf(over, game.endedAt, now), ...(byHand ? { autoEnteredAt: null } : {}) };
    const written = await db.$transaction(async (tx) => {
      // Only the row as read: whoever changed it meanwhile is followed by a sync of their own.
      const { count } = await tx.broadcastGame.updateMany({ where: { id: game.id, stateAt: game.stateAt }, data: { ...data, ...(visible ? { stateAt: now } : {}) } });
      if (count > 0 && visible) await keepStates(tx, [game], now);
      return count;
    });
    if (written > 0 && visible) changed++;
  }
  if (changed > 0) await db.tournament.updateMany({ where: { id: tournamentId }, data: { broadcastRevision: { increment: 1 } } });
  return { changed, recognised };
}
