/** The moves of played games: from the broadcast (or online play), else from a confirmed score sheet. */
import { linkIdOf } from "@/lib/broadcast/linked";
import { linkedPlayers } from "@/lib/broadcast/linked-players";
import { publicViewOf, type BroadcastView } from "@/lib/broadcast/view";
import { db } from "@/lib/db";
import { loadPublishedGames } from "@/lib/score-sheets/store";
import { loadGameFacts } from "./facts-store";
import type { GameFacts } from "./facts";
import type { PlayedGame } from "./load-games";

export interface GameMoves {
  /** The BroadcastGame or ScoreSheet. */
  id: string;
  source: "broadcast" | "sheet";
  pgn: string;
  facts: GameFacts | null;
  /** The colours of the moves are the other way round than the pairing says. */
  turned: boolean;
}

const SEAT = { select: { id: true, name: true, fideId: true } } as const;
const LINKED = { select: { id: true, whitePlayer: SEAT, blackPlayer: SEAT } } as const;

/** By `PlayedGame.id`. A game whose end the reader may not know yet is left out. */
export async function loadMoves(games: readonly PlayedGame[], viewOf: (t: PlayedGame["ownTournament"]) => BroadcastView = publicViewOf): Promise<Map<string, GameMoves>> {
  const out = new Map<string, GameMoves>();
  if (games.length === 0) return out;
  const byId = new Map(games.map((g) => [g.id, g]));
  const tournaments = new Map(games.map((g) => [g.ownTournament.id, g.ownTournament]));
  const cutoffs = new Map([...tournaments].map(([id, t]) => [id, viewOf(t).cutoff]));
  const [rows, sheets] = await Promise.all([
    db.broadcastGame.findMany({
      where: { status: "FINISHED", moveCount: { gt: 0 }, round: { tournamentId: { in: [...tournaments.keys()] } }, OR: [{ pairingId: { not: null } }, { boardPairingId: { not: null } }] },
      select: { id: true, pgn: true, stateAt: true, gameNo: true, pairing: LINKED, boardPairing: LINKED },
    }),
    db.scoreSheet.findMany({ where: { tournamentId: { in: [...tournaments.keys()] }, publishedAt: { not: null } }, distinct: ["tournamentId"], select: { tournamentId: true } }),
  ]);
  for (const row of rows) {
    const link = linkIdOf((row.pairing ?? row.boardPairing)!.id, row.gameNo);
    const game = byId.get(link);
    const cutoff = game && cutoffs.get(game.ownTournament.id);
    const seats = linkedPlayers(row);
    if (!game || !seats?.white || !seats.black || (cutoff && row.stateAt > cutoff)) continue;
    out.set(link, { id: row.id, source: "broadcast", pgn: row.pgn, facts: null, turned: seats.white.id !== game.white.id });
  }
  for (const { tournamentId } of sheets) {
    for (const s of await loadPublishedGames(tournamentId, undefined, cutoffs.get(tournamentId))) {
      const link = linkIdOf(s.gameId, s.no ?? 1);
      const game = byId.get(link);
      if (game && !out.has(link)) out.set(link, { id: s.id, source: "sheet", pgn: s.pgn, facts: null, turned: s.whiteId !== game.white.id });
    }
  }
  const facts = await loadGameFacts([...out.values()].map((m) => m.pgn));
  for (const m of out.values()) m.facts = facts.get(m.pgn) ?? null;
  return out;
}
