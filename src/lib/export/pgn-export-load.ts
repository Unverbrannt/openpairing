// What the PGN of a round is written from. Boards, game numbers and colours
// come from the same candidates the broadcast matches against, so an exported
// file finds its pairings again.

import { db } from "@/lib/db";
import { candidatesFromIndividualRound, candidatesFromTeamRound } from "@/lib/broadcast/candidates";
import { linkIdOf, linkOfRow, parseLinkId } from "@/lib/broadcast/linked";
import { isReversed } from "@/lib/broadcast/linked-players";
import type { DecidedTag } from "@/lib/broadcast/result-tag";
import type { CandidatePairing } from "@/lib/broadcast/types";
import { STANDARD_SP } from "@/lib/chess960/scharnagl";
import { ENCOUNTER_SELECT, encounterConfigOfRound } from "@/lib/encounter/config";
import { encounterGameFormats } from "@/lib/encounter/games";
import { isPairedColour } from "@/lib/encounter/single-games";
import { sectionOfGame } from "@/lib/match-format/sections";
import { startFenFor } from "@/lib/online/rules";
import { phaseOfRound } from "@/lib/round-phases/phases";
import { loadPublishedGames } from "@/lib/score-sheets/store";
import { TEAM_MATCH_ORDER } from "@/lib/team/match-order";
import { isTeamSystem } from "@/lib/tournament-types";
import type { PgnExportGame, PgnExportRound, PgnPlayer } from "./pgn-export";
import { pgnTimeControl } from "./pgn-time-control";

const PLAYER = { select: { id: true, name: true, fideId: true, ratingInternational: true, ratingInternationalAtStart: true, ratingNational: true, ratingNationalAtStart: true } } as const;
const GAME = { select: { pgn: true, resultTag: true, gameNo: true, pairingId: true, boardPairingId: true } } as const;

interface Row {
  white: PlayerRow;
  black: PlayerRow | null;
  /** The game's own time control, where its section has one. */
  timeControl: (gameNo: number) => string | null | undefined;
  date: Date | null;
}
interface PlayerRow {
  name: string;
  fideId: string | null;
  ratingInternational: number | null;
  ratingInternationalAtStart: number | null;
  ratingNational: number | null;
  ratingNationalAtStart: number | null;
}

/** The FIDE rating; the national one for who has none. */
const person = (p: PlayerRow): PgnPlayer => ({ name: p.name, fideId: p.fideId?.trim() || null, elo: p.ratingInternationalAtStart || p.ratingInternational || p.ratingNationalAtStart || p.ratingNational || null });
const MIRRORED: Record<DecidedTag, DecidedTag> = { "1-0": "0-1", "0-1": "1-0", "1/2-1/2": "1/2-1/2" };
const decided = (tag: string | null | undefined): DecidedTag | null => (tag && tag in MIRRORED ? (tag as DecidedTag) : null);

/** The rounds that have pairings, and the one being played: the first not finished (a schedule is paired in one go), else the latest. */
export async function pairedRounds(tournamentId: string): Promise<{ numbers: number[]; current: number | undefined }> {
  const rounds = await db.round.findMany({
    where: { tournamentId, OR: [{ pairings: { some: {} } }, { teamPairings: { some: {} } }] },
    orderBy: { roundNumber: "asc" },
    select: { roundNumber: true, status: true },
  });
  return { numbers: rounds.map((r) => r.roundNumber), current: (rounds.find((r) => r.status !== "COMPLETED") ?? rounds.at(-1))?.roundNumber };
}

/** Every game of a round with two players, in board order; null when there is no such round. */
export async function loadPgnRound(tournamentId: string, roundNumber: number): Promise<PgnExportRound | null> {
  const [tournament, round] = await Promise.all([
    db.tournament.findUniqueOrThrow({
      where: { id: tournamentId },
      select: {
        name: true, type: true, location: true, dateFrom: true, dateTo: true, timeControl: true, onlinePlay: true, roundPhases: true,
        chess960: true, chess960Mode: true, chess960Sp: true, ...ENCOUNTER_SELECT,
        roundSchedules: { where: { roundNumber }, select: { dateTime: true } },
      },
    }),
    db.round.findFirst({
      where: { tournamentId, roundNumber },
      select: { id: true, roundNumber: true, chess960Sp: true, pairingSystem: true, koRoundIndex: true, koTiebreakStage: true, stage: { select: { pairingSystem: true } } },
    }),
  ]);
  if (!round) return null;

  const rows = new Map<string, Row>();
  const recorded = new Map<string, { pgn: string; resultTag: string | null }>();
  let candidates: CandidatePairing[];
  if (isTeamSystem(tournament.type)) {
    const matches = await db.teamPairing.findMany({
      where: { roundId: round.id },
      orderBy: TEAM_MATCH_ORDER,
      select: {
        id: true, koMatchNumber: true, gameTimeControl: true, scheduledAt: true,
        boardPairings: { select: { id: true, boardNumber: true, result: true, chess960Sp: true, whitePlayer: PLAYER, blackPlayer: PLAYER, broadcastGame: GAME } },
      },
    });
    for (const m of matches) {
      for (const b of m.boardPairings) {
        rows.set(b.id, { white: b.whitePlayer, black: b.blackPlayer, timeControl: () => m.gameTimeControl, date: m.scheduledAt });
        if (b.broadcastGame) recorded.set(b.id, b.broadcastGame);
      }
    }
    candidates = candidatesFromTeamRound(tournament, round, matches);
  } else {
    const pairings = await db.pairing.findMany({
      where: { roundId: round.id },
      orderBy: [{ boardNumber: "asc" }, { koMatchNumber: "asc" }],
      select: {
        id: true, boardNumber: true, koMatchNumber: true, result: true, encounterResults: true, chess960Sp: true, gameTimeControl: true,
        whitePlayer: PLAYER, blackPlayer: PLAYER, broadcastGames: GAME,
      },
    });
    const encounter = encounterConfigOfRound(tournament, { pairingSystem: round.pairingSystem, stagePairingSystem: round.stage?.pairingSystem, koRoundIndex: round.koRoundIndex });
    for (const p of pairings) {
      const formats = encounterGameFormats(p.encounterResults);
      rows.set(p.id, {
        white: p.whitePlayer,
        black: p.blackPlayer,
        timeControl: (no) => formats[no - 1]?.gameTimeControl ?? sectionOfGame(encounter?.sections, no)?.timeControl ?? p.gameTimeControl,
        date: null,
      });
      for (const g of p.broadcastGames) recorded.set(linkOfRow(g)!, g);
    }
    candidates = candidatesFromIndividualRound(tournament, round, pairings, encounter);
  }
  for (const g of await loadPublishedGames(tournamentId, roundNumber)) {
    const link = linkIdOf(g.gameId, g.no ?? 1);
    if (!recorded.has(link)) recorded.set(link, g);
  }

  const phase = phaseOfRound(tournament, { roundNumber, pairingSystem: round.pairingSystem, stagePairingSystem: round.stage?.pairingSystem, koRoundIndex: round.koRoundIndex });
  // A tiebreak game has a time of its own, which is not stored.
  const roundTime = round.koTiebreakStage ? null : (phase?.timeControl ?? tournament.timeControl);
  const oneDay = tournament.dateFrom && (!tournament.dateTo || tournament.dateTo.getTime() === tournament.dateFrom.getTime()) ? tournament.dateFrom : null;
  const roundDate = tournament.roundSchedules[0]?.dateTime ?? oneDay;

  const games = candidates.flatMap((c): PgnExportGame[] => {
    const { id, gameNo } = parseLinkId(c.id);
    const row = rows.get(id)!;
    if (!row.black) return [];
    const [white, black] = isPairedColour(gameNo) ? [row.white, row.black] : [row.black, row.white];
    const game = recorded.get(c.id);
    // Played with the colours changed over: the players go with their moves.
    const turned = game !== undefined && isReversed(game.pgn, { whitePlayer: white, blackPlayer: black });
    const official = c.resultTag ? (turned ? MIRRORED[c.resultTag] : c.resultTag) : null;
    return [{
      board: c.boardNumber,
      gameNo: c.gameNo ?? null,
      white: person(turned ? black : white),
      black: person(turned ? white : black),
      result: official ?? (c.decided ? null : decided(game?.resultTag)),
      date: row.date ?? roundDate,
      timeControl: pgnTimeControl(row.timeControl(gameNo) ?? roundTime),
      startFen: c.chess960Sp == null || c.chess960Sp === STANDARD_SP ? null : startFenFor(c.chess960Sp),
      recorded: game?.pgn ?? null,
    }];
  });
  games.sort((a, b) => a.board - b.board || (a.gameNo ?? 0) - (b.gameNo ?? 0));
  return { event: tournament.name, site: tournament.location?.trim() || (tournament.onlinePlay ? "Online" : null), round: roundNumber, games };
}
