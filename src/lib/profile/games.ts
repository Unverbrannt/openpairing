/**
 * The games of a profile with their moves (docs/plans/one-tournament-stages-weights-profile.md, 5.2):
 * broadcast and online games that are over and have an official result, and
 * the score sheets a player confirmed. Whose games: the rows of
 * `findPlayersForProfileKey` in its public view, so the visibility setting
 * and drafts are respected as everywhere on the profile. A pairing names the
 * player: never the name in the PGN.
 */
import type { TimeControlType } from "@/generated/prisma/client";
import { linkedPlayers } from "@/lib/broadcast/linked-players";
import { isLiveBoard, PHASE_SELECT } from "@/lib/broadcast/phase";
import { gamesAsOf } from "@/lib/broadcast/states";
import { publicViewOf } from "@/lib/broadcast/view";
import { db } from "@/lib/db";
import { loadPlayedGames } from "@/lib/stats/load-games";
import { loadMoves } from "@/lib/stats/load-moves";
import { openingFamily } from "@/lib/stats/openings";
import { findPlayersForProfileKey } from "./aggregate";

export interface ProfileGame {
  id: string;
  /** Broadcast (or played online), or entered by the player from the score sheet. */
  source: "broadcast" | "sheet";
  /** The whole tournament, not the stage. */
  tournament: { id: string; name: string; date: Date | null };
  /** The day it was played, `2027-01-02`. */
  day: string | null;
  round: number;
  white: string;
  black: string;
  colour: "white" | "black";
  opponent: string;
  /** In that tournament; 0 = none. */
  opponentRating: number;
  format: TimeControlType;
  result: string;
  eco: string | null;
  opening: string | null;
  /** What the filter groups by. */
  family: string | null;
  moves: number | null;
  /** The last position. */
  fen: string | null;
  pgn: string;
}

const TAG = { 1: "1-0", 0: "0-1", 0.5: "1/2-1/2" } as const;

/** Newest first. */
export async function loadProfileGames(profileKey: string): Promise<ProfileGame[]> {
  const own = new Set((await findPlayersForProfileKey(profileKey, { publicView: true })).map((p) => p.id));
  if (own.size === 0) return [];
  const played = await loadPlayedGames({ playerIds: [...own] });
  const moves = await loadMoves(played);
  return played
    .flatMap((g): ProfileGame[] => {
      const m = moves.get(g.id);
      if (!m) return [];
      const [white, black] = m.turned ? [g.black, g.white] : [g.white, g.black];
      const colour = own.has(white.id) ? "white" : "black";
      const opponent = colour === "white" ? black : white;
      const opening = m.facts?.opening ?? null;
      return [{
        id: m.id, source: m.source, tournament: { id: g.tournament.id, name: g.tournament.name, date: g.ownTournament.followUpOf?.main.dateFrom ?? g.ownTournament.dateFrom },
        day: g.day, round: g.round, white: white.name, black: black.name, colour, opponent: opponent.name, opponentRating: opponent.rating, format: g.format,
        result: TAG[m.turned ? ((1 - g.score) as 0 | 0.5 | 1) : g.score],
        eco: m.facts?.eco ?? null, opening, family: opening && openingFamily(opening), moves: m.facts?.moves ?? null, fen: m.facts?.fen ?? null, pgn: m.pgn,
      }];
    })
    .sort((a, b) => (b.tournament.date?.getTime() ?? 0) - (a.tournament.date?.getTime() ?? 0) || a.tournament.id.localeCompare(b.tournament.id) || b.round - a.round);
}

export interface LiveProfileGame {
  id: string;
  tournament: { id: string; name: string; slug: string };
  round: number;
  white: string;
  black: string;
  moves: number;
  fen: string;
}

/** The player's games under way, as late as the public sees them. */
export async function loadLiveProfileGames(profileKey: string): Promise<LiveProfileGame[]> {
  const players = (await findPlayersForProfileKey(profileKey, { publicView: true })).filter((p) => p.tournament.status === "IN_PROGRESS");
  if (players.length === 0) return [];
  const ids = players.map((p) => p.id);
  const seat = { OR: [{ whitePlayerId: { in: ids } }, { blackPlayerId: { in: ids } }] };
  const PERSON = { select: { id: true, name: true, fideId: true } } as const;
  const PLAYERS = { select: { whitePlayer: PERSON, blackPlayer: PERSON } } as const;
  const rows = await db.broadcastGame.findMany({
    where: { OR: [{ pairing: seat }, { boardPairing: seat }] },
    select: {
      id: true, pgn: true, currentFen: true, stateAt: true, gameNo: true, ...PHASE_SELECT, pairing: PLAYERS, boardPairing: PLAYERS,
      round: { select: { roundNumber: true, tournament: { select: { id: true, name: true, publicSlug: true, broadcastDelayMinutes: true } } } },
    },
  });
  const out: LiveProfileGame[] = [];
  for (const stored of rows) {
    const t = stored.round.tournament;
    const [g] = await gamesAsOf([stored], publicViewOf(t).cutoff);
    const seats = g && linkedPlayers(g);
    if (!g || !isLiveBoard(g) || !seats?.white || !seats.black) continue;
    out.push({ id: g.id, tournament: { id: t.id, name: t.name, slug: t.publicSlug ?? t.id }, round: g.round.roundNumber, white: seats.white.name, black: seats.black.name, moves: Math.ceil(g.moveCount / 2), fen: g.currentFen });
  }
  return out;
}
