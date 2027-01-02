import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { requireTournamentAccess } from "@/lib/auth-helpers";
import { authed, route } from "@/lib/api/route";
import { boardPhase, PHASE_SELECT } from "@/lib/broadcast/phase";
import { extractPgnTag } from "@/lib/broadcast/pgn-tags";
import { resultSuggestion } from "@/lib/broadcast/suggestion";
import { ENCOUNTER_SELECT, encounterConfigOfRound } from "@/lib/encounter/config";

const PERSON = { select: { name: true, fideId: true } } as const;
const PLAYERS = { whitePlayer: PERSON, blackPlayer: PERSON } as const;

/**
 * Arbiter view of ingested games (UNMATCHED first, for the manual-match
 * table). Optional `?roundId=` filter.
 */
type Params = { id: string };

export const GET = route<Params>(
  "GET /api/tournaments/[id]/broadcast/games",
  { ns: "apiError" },
  async (request, { id }) => {
    authed(await requireTournamentAccess(id));

    const roundId = new URL(request.url).searchParams.get("roundId");

    const tournament = await db.tournament.findUniqueOrThrow({ where: { id }, select: { type: true, ...ENCOUNTER_SELECT } });
    const games = await db.broadcastGame.findMany({
      where: { round: { tournamentId: id }, ...(roundId ? { roundId } : {}) },
      select: {
        id: true,
        ...PHASE_SELECT,
        autoEnteredAt: true,
        resultTag: true,
        venueBoard: true,
        whiteClockSec: true,
        blackClockSec: true,
        lastError: true,
        lastMoveAt: true,
        updatedAt: true,
        pgn: true,
        sourceId: true,
        roundId: true,
        pairingId: true,
        boardPairingId: true,
        gameNo: true,
        pairing: { select: { id: true, result: true, encounterResults: true, ...PLAYERS } },
        boardPairing: { select: { id: true, result: true, ...PLAYERS } },
        round: { select: { roundNumber: true, pairingSystem: true, koRoundIndex: true, stage: { select: { pairingSystem: true } } } },
      },
      orderBy: [{ round: { roundNumber: "asc" } }, { venueBoard: "asc" }],
    });

    return NextResponse.json(
      games.map(({ pgn, round, pairing, boardPairing, source, ...game }) => ({
        ...game,
        phase: boardPhase({ ...game, source }),
        // The result the game ends with, entered only when the arbiter says so.
        ...resultSuggestion({
          pgn,
          resultTag: game.resultTag,
          gameNo: game.gameNo,
          pairing,
          boardPairing,
          encounter: encounterConfigOfRound(tournament, { pairingSystem: round.pairingSystem, stagePairingSystem: round.stage?.pairingSystem, koRoundIndex: round.koRoundIndex }) !== null,
        }),
        roundNumber: round.roundNumber,
        whiteName: extractPgnTag(pgn, "White"),
        blackName: extractPgnTag(pgn, "Black"),
      })),
    );
  },
);
