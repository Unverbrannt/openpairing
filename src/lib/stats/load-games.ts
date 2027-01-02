/**
 * The games played over the board (or online) behind every statistic: of some
 * players, or of a tournament. Byes and forfeits are left out, and what a
 * visitor may not know yet: results of delayed boards, held captain reports.
 */
import type { GameResult, KoTiebreakStage, Prisma, TimeControlType } from "@/generated/prisma/client";
import { linkIdOf } from "@/lib/broadcast/linked";
import { publicViewOf, type BroadcastView } from "@/lib/broadcast/view";
import { withheldResults } from "@/lib/broadcast/withheld";
import { db } from "@/lib/db";
import { encounterGameFormats, parseEncounterResults } from "@/lib/encounter/games";
import { isPairedColour } from "@/lib/encounter/single-games";
import { withoutHeldBoards } from "@/lib/league/held-results";
import { effectiveRating } from "@/lib/pairing/rating-snapshot";
import { stageOf } from "@/lib/profile/aggregate";
import { derivePlayerProfileKey } from "@/lib/profile/key";
import { WHOLE_STATUS_SELECT } from "@/lib/main-tournament/where";
import type { Score } from "./types";

const PERSON = {
  select: {
    id: true, name: true, club: true, startingRank: true, fideId: true, pkz: true, dwzIndex: true, nationalId: true,
    ratingNational: true, ratingInternational: true, ratingNationalAtStart: true, ratingInternationalAtStart: true,
  },
} as const;
const TOURNAMENT = {
  select: {
    id: true, name: true, dateFrom: true, status: true, rounds: true, timeControlType: true, sortingDisplay: true, broadcastDelayMinutes: true, leagueReleaseResults: true, timeControl: true, matchSections: true, encounterSections: true, roundPhases: true,
    postalCode: true, location: true, latitude: true, longitude: true, ...WHOLE_STATUS_SELECT,
    followUpOf: { select: { main: { select: { id: true, name: true, dateFrom: true, status: true, ...WHOLE_STATUS_SELECT } } } },
    followUps: { select: { id: true }, take: 1 },
    roundSchedules: { select: { roundNumber: true, dateTime: true } },
    roundsList: { where: { koTiebreakStage: null, status: { not: "PENDING" } }, select: { roundNumber: true }, orderBy: { roundNumber: "desc" }, take: 1 },
  },
} satisfies { select: Prisma.TournamentSelect };
const ROUND = { select: { roundNumber: true, tournamentId: true, koTiebreakStage: true } } as const;

type Row = Prisma.PlayerGetPayload<typeof PERSON>;
type StatTournament = Prisma.TournamentGetPayload<typeof TOURNAMENT>;
export interface Person {
  id: string;
  /** The same person in every tournament. */
  key: string;
  name: string;
  club: string | null;
  startingRank: number;
  rating: number;
}
export interface PlayedGame {
  /** The pairing, and the game's number in an encounter (`linkIdOf`). */
  id: string;
  /** The whole tournament, not the stage. */
  tournament: { id: string; name: string; completed: boolean };
  ownTournament: StatTournament;
  day: string | null;
  clock: number | null;
  round: number;
  lastRound: boolean;
  tiebreak: boolean;
  board: number;
  format: TimeControlType;
  white: Person;
  black: Person;
  /** White's points. */
  score: Score;
}

const SCORE: Partial<Record<GameResult, Score>> = { WHITE_WIN: 1, BLACK_WIN: 0, DRAW: 0.5 };
/** Somebody without an id of their own is the same person by name and club. */
const personOf = (p: Row, sorting: StatTournament["sortingDisplay"]): Person => ({
  id: p.id,
  key: derivePlayerProfileKey(p) ?? `name:${p.name.trim().toLowerCase()}|${(p.club ?? "").trim().toLowerCase()}`,
  name: p.name,
  club: p.club?.trim() || null,
  startingRank: p.startingRank,
  rating: effectiveRating(p, sorting),
});

const CLOCK = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Berlin", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
function localTime(at: Date): { day: string; clock: number } {
  const part = Object.fromEntries(CLOCK.formatToParts(at).map((p) => [p.type, p.value]));
  return { day: `${part.year}-${part.month}-${part.day}`, clock: Number(part.hour) * 60 + Number(part.minute) };
}

const formatOf = (own: TimeControlType | null | undefined, tiebreak: KoTiebreakStage | null, t: StatTournament): TimeControlType => own ?? (tiebreak === "RAPID" ? "RAPID" : tiebreak ? "BLITZ" : t.timeControlType);

/** In playing order. `viewOf`: how late the reader sees live boards; default: as the public. */
export async function loadPlayedGames(where: { playerIds: readonly string[] } | { tournamentId: string }, viewOf: (t: StatTournament) => BroadcastView = publicViewOf): Promise<PlayedGame[]> {
  const played = { not: "PENDING" } as const;
  const seats = "playerIds" in where ? { OR: [{ whitePlayerId: { in: [...where.playerIds] } }, { blackPlayerId: { in: [...where.playerIds] } }] } : null;
  const [pairings, boards] = await Promise.all([
    db.pairing.findMany({
      where: { blackPlayerId: { not: null }, ...(seats ?? {}), round: { status: played, ...("tournamentId" in where ? { tournamentId: where.tournamentId } : {}) } },
      select: { id: true, boardNumber: true, result: true, encounterResults: true, gameFormat: true, round: ROUND, whitePlayer: PERSON, blackPlayer: PERSON },
    }),
    db.boardPairing.findMany({
      where: { blackPlayerId: { not: null }, ...(seats ?? {}), teamPairing: { round: { status: played, ...("tournamentId" in where ? { tournamentId: where.tournamentId } : {}) } } },
      select: { id: true, boardNumber: true, result: true, teamPairing: { select: { gameFormat: true, reportStatus: true, round: ROUND } }, whitePlayer: PERSON, blackPlayer: PERSON },
    }),
  ]);
  const ids = [...new Set([...pairings.map((p) => p.round.tournamentId), ...boards.map((b) => b.teamPairing.round.tournamentId)])];
  const tournaments = new Map((await db.tournament.findMany({ where: { id: { in: ids } }, ...TOURNAMENT })).map((t) => [t.id, t]));
  const withheld = new Set<string>();
  for (const t of tournaments.values()) for (const id of await withheldResults(viewOf(t), { tournamentId: t.id })) withheld.add(id);

  const games: (PlayedGame & { no: number })[] = [];
  const add = (row: { id: string; boardNumber: number; whitePlayer: Row; blackPlayer: Row | null }, round: { roundNumber: number; tournamentId: string; koTiebreakStage: KoTiebreakStage | null }, no: number, result: GameResult, own: TimeControlType | null | undefined) => {
    const id = linkIdOf(row.id, no);
    const score = SCORE[result];
    if (score === undefined || !row.blackPlayer || withheld.has(id)) return;
    const t = tournaments.get(round.tournamentId)!;
    const whole = stageOf(t);
    const at = t.roundSchedules.find((s) => s.roundNumber === round.roundNumber)?.dateTime;
    const time = at ? localTime(at) : null;
    const [white, black] = [personOf(row.whitePlayer, t.sortingDisplay), personOf(row.blackPlayer, t.sortingDisplay)];
    const turned = !isPairedColour(no);
    const last = t.status === "COMPLETED" ? (t.roundsList[0]?.roundNumber ?? t.rounds) : t.rounds;
    games.push({
      id, no,
      tournament: { id: whole?.mainId ?? t.id, name: whole?.name ?? t.name, completed: whole?.completed ?? t.status === "COMPLETED" },
      ownTournament: t,
      day: time?.day ?? t.dateFrom?.toISOString().slice(0, 10) ?? null,
      clock: time?.clock ?? null,
      round: round.roundNumber,
      // A stage before another one has no last round.
      lastRound: t.followUps.length === 0 && round.koTiebreakStage === null && round.roundNumber === last,
      tiebreak: round.koTiebreakStage !== null,
      board: row.boardNumber,
      format: formatOf(own, round.koTiebreakStage, t),
      white: turned ? black : white,
      black: turned ? white : black,
      score: turned ? ((1 - score) as Score) : score,
    });
  };
  for (const p of pairings) {
    const single = parseEncounterResults(p.encounterResults);
    if (!single) add(p, p.round, 1, p.result, p.gameFormat);
    else single.forEach((result, i) => add(p, p.round, i + 1, result, encounterGameFormats(p.encounterResults)[i]?.gameFormat ?? p.gameFormat));
  }
  for (const t of tournaments.values()) {
    const own = boards.filter((b) => b.teamPairing.round.tournamentId === t.id);
    for (const b of withoutHeldBoards(own, (x) => x.teamPairing.reportStatus, { publicView: true, releaseResults: t.leagueReleaseResults !== false })) add(b, b.teamPairing.round, 1, b.result, b.teamPairing.gameFormat);
  }
  const date = (g: PlayedGame) => g.day ?? "";
  return games.sort((a, b) => date(a).localeCompare(date(b)) || a.ownTournament.id.localeCompare(b.ownTournament.id) || a.round - b.round || (a.clock ?? 0) - (b.clock ?? 0) || a.board - b.board || a.no - b.no);
}
