// The live boards as the projector shows them: without the broadcast delay,
// with both players' rating and points and the last move. Only behind the
// projector's secret link or a sign-in (src/lib/api/projector.ts).

import { db } from "@/lib/db";
import { linkedPlayers, shownNames } from "@/lib/broadcast/linked-players";
import { isOver, shownResult } from "@/lib/broadcast/outcome";
import { broadcastFollowsResults } from "@/lib/broadcast/auto-results";
import { boardPhase, isPublicBoard, type BoardPhase } from "@/lib/broadcast/phase";
import { replayCached, trailOf } from "@/lib/broadcast/replay";
import { extractPgnTag } from "@/lib/broadcast/pgn-tags";
import { getPlayerRating } from "@/lib/pairing/converter";
import { scoresBeforeForRound } from "@/lib/rounds/load-round";
import { readProjectorLive, type LiveGame, type ProjectorLive } from "./projector-live";

export interface ProjectorPlayer {
  name: string;
  rating: number | null;
  /** Before this round. */
  points: number | null;
  clockSec: number | null;
}

export interface ProjectorGame extends LiveGame {
  pairingId: string | null;
  white: ProjectorPlayer;
  black: ProjectorPlayer;
  fen: string;
  /** The last positions up to `fen`, oldest first. */
  trail: string[];
  phase: BoardPhase;
  moveCount: number;
  /** "23. Nf3", "23… Qe7"; null before the first move. */
  lastMove: { text: string; squares: string[] } | null;
  /** The side to move, while the game runs. */
  toMove: "white" | "black" | null;
  result: string | null;
}

export interface ProjectorGames {
  live: ProjectorLive;
  games: ProjectorGame[];
  /** The server's time: a finished board leaves by it. */
  now: string;
}

const PERSON = { select: { id: true, name: true, fideId: true, ratingNational: true, ratingInternational: true, ratingNationalAtStart: true, ratingInternationalAtStart: true } } as const;

/** Points change with the rounds before only; the boards are asked for every few seconds. */
const POINTS_MS = 30_000;
const points = new Map<string, { at: number; value: ReturnType<typeof scoresBeforeForRound> }>();
function pointsBefore(tournamentId: string, round: number, stageId: string | null) {
  const key = `${tournamentId}:${round}`;
  const known = points.get(key);
  if (known && Date.now() - known.at < POINTS_MS) return known.value;
  if (points.size > 200) points.clear();
  const value = scoresBeforeForRound(tournamentId, round, stageId);
  points.set(key, { at: Date.now(), value });
  return value;
}

export async function getProjectorGames(tournamentId: string, roundNumber: number): Promise<ProjectorGames> {
  await broadcastFollowsResults(tournamentId, roundNumber);
  const [tournament, rows] = await Promise.all([
    db.tournament.findUniqueOrThrow({ where: { id: tournamentId }, select: { projectorLive: true, sortingDisplay: true } }),
    db.broadcastGame.findMany({
      where: { round: { tournamentId, roundNumber } },
      include: {
        source: { select: { kind: true, status: true, interruptedAt: true } },
        round: { select: { stageId: true } },
        pairing: { select: { id: true, boardNumber: true, whitePlayer: PERSON, blackPlayer: PERSON } },
        boardPairing: { select: { boardNumber: true, teamPairing: { select: { matchNumber: true } }, whitePlayer: PERSON, blackPlayer: PERSON } },
      },
    }),
  ]);
  const scores = rows.length > 0 ? (await pointsBefore(tournamentId, roundNumber, rows[0].round.stageId)).scoresBefore : undefined;
  const games = rows.filter(isPublicBoard).map((g): ProjectorGame => {
    const seats = linkedPlayers(g);
    const names = shownNames(g);
    const replay = replayCached(g.pgn);
    const { plies } = replay;
    const last = plies.at(-1);
    const player = (side: "white" | "black"): ProjectorPlayer => {
      const p = seats?.[side];
      const named = Number(extractPgnTag(g.pgn, side === "white" ? "WhiteElo" : "BlackElo"));
      const rating = p ? getPlayerRating(p.ratingNationalAtStart ?? p.ratingNational, p.ratingInternationalAtStart ?? p.ratingInternational, tournament.sortingDisplay) : named;
      return {
        name: side === "white" ? names.whiteName : names.blackName,
        rating: rating > 0 ? rating : null,
        // No row in the scores: no game scored yet. No scores at all: a knockout, a team event.
        points: p && scores ? (scores[p.id] ?? 0) : null,
        clockSec: side === "white" ? g.whiteClockSec : g.blackClockSec,
      };
    };
    const [, turn, , , , fullMove] = g.currentFen.split(" ");
    const moved = turn === "w" ? "…" : ".";
    return {
      id: g.id,
      // A game no pairing has yet ends with its PGN's result too.
      status: isOver(g) ? "FINISHED" : g.status,
      board: g.pairing?.boardNumber ?? g.boardPairing?.boardNumber ?? g.venueBoard,
      match: g.boardPairing?.teamPairing.matchNumber ?? null,
      pairingId: g.pairingId,
      endedAt: g.endedAt?.toISOString() ?? null,
      white: player("white"),
      black: player("black"),
      fen: g.currentFen,
      trail: trailOf(replay),
      phase: isOver(g) ? "finished" : boardPhase(g),
      moveCount: g.moveCount,
      lastMove: last ? { text: `${turn === "w" ? Number(fullMove) - 1 : fullMove}${moved} ${last.san}`, squares: [last.from, last.to].filter((s): s is string => s !== null) } : null,
      toMove: isOver(g) ? null : turn === "w" ? "white" : "black",
      result: isOver(g) ? shownResult({ ...g, status: "FINISHED" }) : null,
    };
  });
  const order = (g: ProjectorGame) => [Number(g.status === "UNMATCHED"), g.match ?? 0, g.board ?? 9999];
  games.sort((a, b) => order(a).reduce((d, n, i) => d || n - order(b)[i], 0));
  return { live: readProjectorLive(tournament.projectorLive), games, now: new Date().toISOString() };
}
