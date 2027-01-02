// "Players for DGT LiveChess" (docs/plans/broadcast-delay-results-projector.md):
// every player of the tournament in a PGN, so LiveChess knows them before the
// draw. A PGN holds games only, so places 1 and 2, 3 and 4 … stand as
// opponents; with an odd number the last one meets place 1 once more. The
// file is all there is of these pairings: nothing is written.

import { db } from "@/lib/db";
import { getStandingsCategory, isTeamSystem } from "@/lib/tournament-types";
import { loadClassicStandings } from "@/lib/standings/classic-standings";
import { emptyHeaders, makePgn, defaultGame, type PgnNodeData } from "chessops/pgn";
import { fileStem } from "./format-files";

export interface ListedPlayer {
  name: string;
  title: string | null;
  fideId: string | null;
  elo: number | null;
}

/** Every player at least once; empty for fewer than two. */
export function listPairs<P>(players: readonly P[]): [P, P][] {
  if (players.length < 2) return [];
  return Array.from({ length: Math.ceil(players.length / 2) }, (_, i) => [players[2 * i], players[2 * i + 1] ?? players[0]]);
}

/** With the tags LiveChess itself writes: round 1, the board behind the point. */
export function playerListPgn(event: string, players: readonly ListedPlayer[]): string {
  return listPairs(players)
    .map(([white, black], i) => {
      const game = defaultGame<PgnNodeData>(emptyHeaders);
      const set = (key: string, value: string | number | null) => {
        if (value !== null && value !== "") game.headers.set(key, String(value).replace(/\s+/g, " ").trim());
      };
      // Says what it is wherever the file is opened.
      set("Event", `${event} - Spielerliste, keine Auslosung`);
      set("Site", "?");
      set("Date", "????.??.??");
      set("Round", `1.${i + 1}`);
      set("White", white.name);
      set("Black", black.name);
      set("Result", "*");
      set("WhiteTitle", white.title);
      set("BlackTitle", black.title);
      set("WhiteElo", white.elo);
      set("BlackElo", black.elo);
      set("WhiteFideId", white.fideId);
      set("BlackFideId", black.fideId);
      return makePgn(game).trimEnd() + "\n";
    })
    .join("\n");
}

export const playerListFileName = (event: string): string => `${fileStem(event)}_Spielerliste_keine-Auslosung.pgn`;

/** All players: by the standings once a round is finished, else by the starting list; teams by their place, their players by board. */
export async function loadPlayerList(tournamentId: string): Promise<{ event: string; players: ListedPlayer[] }> {
  const tournament = await db.tournament.findUniqueOrThrow({
    where: { id: tournamentId },
    select: {
      name: true,
      type: true,
      players: {
        orderBy: [{ startingRank: "asc" }, { name: "asc" }],
        select: {
          id: true, name: true, title: true, fideId: true, ratingNational: true, ratingInternational: true, ratingNationalAtStart: true, ratingInternationalAtStart: true,
          teamMember: { select: { boardNumber: true, team: { select: { id: true, startingRank: true } } } },
        },
      },
      roundsList: { where: { status: "COMPLETED" }, take: 1, select: { id: true } },
    },
  });
  const place = new Map<string, number>();
  const note = (id: string) => {
    if (!place.has(id)) place.set(id, place.size);
  };
  if (tournament.roundsList.length > 0 && getStandingsCategory(tournament.type)) {
    const loaded = await loadClassicStandings(tournamentId, tournament.type);
    if (loaded.category === "wam") loaded.standings.groups.forEach((g) => g.standings.rows.forEach((r) => note(r.playerId)));
    else if (loaded.category === "team") loaded.standings.rows.forEach((r) => note(r.teamId));
    else if (loaded.category === "individual") loaded.standings.rows.forEach((r) => note(r.playerId));
    else loaded.standings.entries.forEach((e) => note(e.playerId));
  }
  const team = isTeamSystem(tournament.type);
  const key = (p: (typeof tournament.players)[number], i: number): number[] => {
    const own = team ? p.teamMember?.team.id : p.id;
    const at = own ? (place.get(own) ?? Infinity) : Infinity;
    return team ? [at, p.teamMember?.team.startingRank ?? Infinity, p.teamMember?.boardNumber ?? Infinity, i] : [at, i];
  };
  const players = tournament.players
    .map((p, i) => ({ p, key: key(p, i) }))
    .sort((a, b) => a.key.map((n, i) => (n === b.key[i] ? 0 : n - b.key[i])).find((d) => d !== 0) ?? 0)
    .map(({ p }) => ({
      name: p.name,
      title: p.title,
      fideId: p.fideId?.trim() || null,
      elo: p.ratingInternationalAtStart || p.ratingInternational || p.ratingNationalAtStart || p.ratingNational || null,
    }));
  return { event: tournament.name, players };
}
