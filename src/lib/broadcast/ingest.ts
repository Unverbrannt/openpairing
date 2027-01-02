// Ingest pipeline: parse → match → diff → write BroadcastGame rows, bump
// Tournament.broadcastRevision once per changed batch. Shared by the PGN
// poller, manual uploads, and (Part B) the LiveChess adapters.
//
// The write planning is pure (`planGameWrites`) so it is unit-testable; only
// `ingestPgnText` touches the database.

import { settleRecognised } from "./auto-results";
import { endOf, isOver } from "./outcome";
import { keepStates } from "./states";
import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { ENCOUNTER_SELECT, encounterConfigOf, encounterConfigOfRound } from "@/lib/encounter/config";
import {
  candidatesFromIndividualRound,
  candidatesFromTeamRound,
  type CandidateLinkKind,
} from "./candidates";
import { gameChanged } from "./diff";
import { linkOfRow, parseLinkId } from "./linked";
import { isReversed } from "./linked-players";
import { matchGames, namesMatch } from "./match";
import { gameNumberHint, parseMultiGamePgn } from "./parse";
import { extractPgnTag } from "./pgn-tags";
import { BROADCAST_SUBMIT_EMAIL_SENTINEL } from "@/lib/validations/broadcast";
import { GAME_RESULT_OF_TAG } from "./result-tag";
import { mirrorResultForColorSwap } from "@/lib/pairing/color-swap";
import type { BoardMapping, CandidatePairing, MatchResult, ParsedGame } from "./types";
import { isTeamSystem } from "@/lib/tournament-types";
import { lockRounds } from "@/lib/rounds/lock";
import { TEAM_MATCH_ORDER } from "@/lib/team/match-order";
import { ROUND_WRITE_TX } from "@/lib/tx-policy";

export type BroadcastGameStatusValue = "LIVE" | "FINISHED" | "UNMATCHED";

export interface ExistingGameRow {
  id: string;
  roundId: string;
  status: BroadcastGameStatusValue;
  pairingId: string | null;
  boardPairingId: string | null;
  /** The game of an encounter (1 elsewhere). */
  gameNo?: number;
  venueBoard: number | null;
  pgn: string;
  currentFen: string;
  moveCount: number;
  resultTag: string | null;
  whiteClockSec: number | null;
  blackClockSec: number | null;
  boardState?: string | null;
  lastError: string | null;
  /** The end of the game as stored (`outcome.ts`). */
  officialTag?: string | null;
  answeredTag?: string | null;
}

export interface PlannedGameData {
  status: BroadcastGameStatusValue;
  pgn: string;
  currentFen: string;
  moveCount: number;
  whiteClockSec: number | null;
  blackClockSec: number | null;
  resultTag: string | null;
  venueBoard: number | null;
  boardState: string | null;
  lastError: string | null;
  pairingId: string | null;
  boardPairingId: string | null;
  gameNo: number;
}

export interface GameWritePlan {
  creates: Array<{ roundId: string; data: PlannedGameData }>;
  updates: Array<{ id: string; data: PlannedGameData; moveCountChanged: boolean }>;
  unchanged: number;
  /** Existing rows accounted for by this batch (updated or unchanged). */
  usedRowIds: Set<string>;
}

/** Names from our own normalized PGN serialization, for identity of unmatched rows. */
function nameKeyFromPgn(pgn: string): string | null {
  const white = extractPgnTag(pgn, "White");
  const black = extractPgnTag(pgn, "Black");
  return white || black ? `${white ?? ""}|${black ?? ""}` : null;
}

function nameKeyFromGame(game: ParsedGame): string | null {
  return game.whiteName || game.blackName
    ? `${game.whiteName ?? ""}|${game.blackName ?? ""}`
    : null;
}

/**
 * Whether a stored row found by its board or its names is this very game. Not
 * so for the next game of the same match, which has the same players at the
 * same board, and for somebody else's game at the board of a linked one.
 */
function isSameGame(row: ExistingGameRow, result: MatchResult): boolean {
  const rowLink = linkOfRow(row);
  if (rowLink === null || rowLink === result.pairingId) return true;
  const { game } = result;
  if (result.pairingId !== null) {
    // The arbiter's link stands against the matcher, unless it is another game of the match.
    return !result.siblings?.includes(rowLink) || (extractPgnTag(row.pgn, "White") === game.whiteName && continues(row, game));
  }
  const white = extractPgnTag(row.pgn, "White");
  const black = extractPgnTag(row.pgn, "Black");
  if (!white || !black || !game.whiteName || !game.blackName) return true;
  return namesMatch(white, game.whiteName) || namesMatch(black, game.blackName) || continues(row, game);
}

/** The same moves, apart from a correction at the end. */
function continues(row: ExistingGameRow, game: ParsedGame): boolean {
  const stored = parseMultiGamePgn(row.pgn)[0]?.sanMoves ?? [];
  const shorter = Math.min(stored.length, game.sanMoves.length);
  let common = 0;
  while (common < shorter && stored[common] === game.sanMoves[common]) common++;
  // At least half: two games of a few moves are not one because both are short.
  return common >= Math.max(shorter - 4, shorter / 2);
}

function plannedData(
  result: MatchResult,
  linkKind: CandidateLinkKind,
  existingLink: Pick<ExistingGameRow, "pairingId" | "boardPairingId" | "gameNo" | "officialTag" | "answeredTag"> | null,
): PlannedGameData {
  const { game } = result;
  // An existing link (manual match or earlier poll) is never overwritten or
  // cleared by ingest — the arbiter's decision wins over the matcher.
  let pairingId = existingLink?.pairingId ?? null;
  let boardPairingId = existingLink?.boardPairingId ?? null;
  let gameNo = existingLink?.gameNo ?? 1;
  if (!pairingId && !boardPairingId && result.pairingId) {
    if (linkKind === "pairing") ({ id: pairingId, gameNo } = parseLinkId(result.pairingId));
    else boardPairingId = result.pairingId;
  }
  const linked = pairingId !== null || boardPairingId !== null;

  const problems = [
    ...(game.error ? [game.error] : []),
    ...result.warnings,
    ...(!linked && result.reason ? [`unmatched: ${result.reason}`] : []),
  ];

  return {
    status: !linked ? "UNMATCHED" : isOver({ resultTag: game.resultTag, officialTag: existingLink?.officialTag ?? null, answeredTag: existingLink?.answeredTag ?? null }) ? "FINISHED" : "LIVE",
    pgn: game.pgn,
    currentFen: game.currentFen,
    moveCount: game.moveCount,
    whiteClockSec: game.whiteClockSec,
    blackClockSec: game.blackClockSec,
    resultTag: game.resultTag,
    venueBoard: game.venueBoard,
    boardState: game.boardState,
    lastError: problems.length > 0 ? problems.join("; ") : null,
    pairingId,
    boardPairingId,
    gameNo,
  };
}

/**
 * Decide creates/updates/no-ops for one round's match results against the
 * source's existing rows. `claimedLinks` are pairing/boardPairing ids already
 * linked by OTHER sources — incoming matches to those are demoted to
 * UNMATCHED instead of tripping the unique constraint.
 */
export function planGameWrites(
  roundId: string,
  results: MatchResult[],
  existing: ExistingGameRow[],
  linkKind: CandidateLinkKind,
  claimedLinks: Set<string> = new Set(),
  /**
   * Whether an incoming game with FEWER moves than the stored row may
   * overwrite it. True only for LIVECHESS (real takebacks). For PGN sources a
   * shorter movetext is most likely a truncated mid-write fetch, so we keep
   * the longer stored game rather than clobber it.
   */
  allowShrink = false,
): GameWritePlan {
  const plan: GameWritePlan = { creates: [], updates: [], unchanged: 0, usedRowIds: new Set() };

  const byLink = new Map<string, ExistingGameRow>();
  const byVenueBoard = new Map<string, ExistingGameRow>();
  const byNames = new Map<string, ExistingGameRow>();
  for (const row of existing) {
    const rowLink = linkOfRow(row);
    if (rowLink) byLink.set(rowLink, row);
    // "Round 3.2" with a Board tag: game 2 of a match is never the row of game 1.
    const hint = gameNumberHint({ Round: extractPgnTag(row.pgn, "Round") ?? "", Board: extractPgnTag(row.pgn, "Board") ?? "" }) ?? "";
    if (row.venueBoard !== null) byVenueBoard.set(`${row.roundId}:${row.venueBoard}:${hint}`, row);
    const nameKey = nameKeyFromPgn(row.pgn);
    if (nameKey) byNames.set(`${row.roundId}:${nameKey}:${hint}`, row);
  }

  const usedRows = plan.usedRowIds;
  const linkedInBatch = new Set<string>();

  for (const result of results) {
    let demoted = result;
    if (result.pairingId && claimedLinks.has(result.pairingId)) {
      demoted = {
        ...result,
        status: "UNMATCHED",
        pairingId: null,
        via: null,
        reason: "pairing-already-matched",
      };
    }

    const game = demoted.game;
    const nameKey = nameKeyFromGame(game);
    const hint = gameNumberHint(game.tags) ?? "";
    const sameGame = (found: ExistingGameRow | undefined) => (found && isSameGame(found, demoted) ? found : undefined);
    const row =
      (demoted.pairingId ? byLink.get(demoted.pairingId) : undefined) ??
      sameGame(game.venueBoard !== null ? byVenueBoard.get(`${roundId}:${game.venueBoard}:${hint}`) : undefined) ??
      sameGame(nameKey ? byNames.get(`${roundId}:${nameKey}:${hint}`) : undefined);

    if (row && usedRows.has(row.id)) continue; // second game claiming the same row
    if (row && row.roundId !== roundId) continue; // round mismatch — leave the old row alone

    const data = plannedData(demoted, linkKind, row ?? null);
    const link = linkOfRow(data);
    if (link) {
      if (linkedInBatch.has(link) && !(row && linkOfRow(row) === link)) {
        continue; // two incoming games resolving to one link — keep the first
      }
      linkedInBatch.add(link);
    }

    if (!row) {
      plan.creates.push({ roundId, data });
      continue;
    }

    usedRows.add(row.id);

    // Guard against a truncated fetch clobbering a longer game: a non-LIVECHESS
    // source may not shrink the stored movetext. A 0-move incoming game (e.g.
    // a parse failure) never overwrites real moves either.
    if (!allowShrink && data.moveCount < row.moveCount) {
      plan.unchanged += 1;
      continue;
    }

    const changed =
      gameChanged(row, data) ||
      row.status !== data.status ||
      row.pairingId !== data.pairingId ||
      row.boardPairingId !== data.boardPairingId ||
      (row.gameNo ?? 1) !== data.gameNo ||
      row.venueBoard !== data.venueBoard ||
      (row.boardState ?? null) !== data.boardState ||
      row.lastError !== data.lastError;

    if (!changed) {
      plan.unchanged += 1;
      continue;
    }
    plan.updates.push({ id: row.id, data, moveCountChanged: row.moveCount !== data.moveCount });
  }

  return plan;
}

export interface IngestSummary {
  parsedGames: number;
  created: number;
  updated: number;
  unchanged: number;
  unmatched: number;
  /** PENDING ResultSubmissions created from result tags (opt-in). */
  suggestedResults: number;
  revisionBumped: boolean;
}

type Logger = (line: string) => void;

const PLAYER_SELECT = {
  select: { id: true, name: true, fideId: true, ratingNational: true, ratingInternational: true, ratingNationalAtStart: true, ratingInternationalAtStart: true },
} as const;

export const BROADCAST_TOURNAMENT_SELECT = { id: true, type: true, chess960: true, chess960Mode: true, chess960Sp: true, ...ENCOUNTER_SELECT } as const;

type BroadcastTournament = Prisma.TournamentGetPayload<{ select: typeof BROADCAST_TOURNAMENT_SELECT }>;

/** What a source says about where its games belong. */
interface MatchScope {
  /** null = the whole tournament: the `Round` tags decide. */
  roundId: string | null;
  mapping: BoardMapping | null;
}

export interface MatchedRound {
  id: string;
  roundNumber: number;
  results: MatchResult[];
  candidates: CandidatePairing[];
}

/**
 * The games of a text on the rounds and pairings they belong to, nothing
 * written: the first half of an ingest, and the preview before a folder is
 * broadcast. Null: the tournament has no round yet.
 */
export async function matchGamesToRounds(tournament: BroadcastTournament, games: readonly ParsedGame[], scope: MatchScope): Promise<MatchedRound[] | null> {
  const tournamentId = tournament.id;
  const isTeam = isTeamSystem(tournament.type);
  const rounds = await db.round.findMany({
    where: { tournamentId, ...(scope.roundId ? { id: scope.roundId } : {}) },
    orderBy: { roundNumber: "asc" },
    select: { id: true, roundNumber: true, chess960Sp: true, pairingSystem: true, koRoundIndex: true, stage: { select: { pairingSystem: true } } },
  });
  if (rounds.length === 0) return null;

  // Group games by target round: PGN Round-tag major number when it names an
  // existing round, else the source's fixed round, else the latest round.
  const byRoundNumber = new Map(rounds.map((r) => [r.roundNumber, r]));
  const defaultRound = scope.roundId
    ? rounds[0]
    : (byRoundNumber.get((await latestRoundWithGames(tournamentId, isTeam)) ?? 0) ?? rounds[rounds.length - 1]);
  const grouped = new Map<string, { round: (typeof rounds)[number]; games: ParsedGame[] }>();
  for (const game of games) {
    const major = game.tags["Round"]?.trim().match(/^(\d+)(\.\d+)*$/)?.[1];
    const round =
      (!scope.roundId && major ? byRoundNumber.get(Number.parseInt(major, 10)) : undefined) ??
      defaultRound;
    const entry = grouped.get(round.id) ?? { round, games: [] };
    entry.games.push(game);
    grouped.set(round.id, entry);
  }

  const matched: MatchedRound[] = [];
  for (const { round, games: roundGames } of grouped.values()) {
    const candidates = isTeam
      ? candidatesFromTeamRound(
          tournament,
          round,
          await db.teamPairing.findMany({
            where: { roundId: round.id },
            // Venue boards count across the matches in their listed order.
            orderBy: TEAM_MATCH_ORDER,
            select: {
              id: true,
              koMatchNumber: true,
              boardPairings: {
                select: {
                  id: true,
                  boardNumber: true,
                  result: true,
                  chess960Sp: true,
                  whitePlayer: PLAYER_SELECT,
                  blackPlayer: PLAYER_SELECT,
                },
              },
            },
          }),
        )
      : candidatesFromIndividualRound(
          tournament,
          round,
          await db.pairing.findMany({
            where: { roundId: round.id },
            orderBy: [{ boardNumber: "asc" }, { koMatchNumber: "asc" }],
            select: {
              id: true,
              boardNumber: true,
              koMatchNumber: true,
              result: true,
              encounterResults: true,
              chess960Sp: true,
              whitePlayer: PLAYER_SELECT,
              blackPlayer: PLAYER_SELECT,
            },
          }),
          encounterConfigOfRound(tournament, { pairingSystem: round.pairingSystem, stagePairingSystem: round.stage?.pairingSystem, koRoundIndex: round.koRoundIndex }),
        );
    matched.push({ id: round.id, roundNumber: round.roundNumber, results: matchGames(roundGames, candidates, scope.mapping), candidates });
  }
  return matched;
}

/**
 * Run one ingest of PGN text for a source. Used by the poller, the manual
 * upload route, and re-runs after mapping changes.
 *
 * `replaceMissing` (manual uploads): rows of this source whose game no longer
 * appears in the text are deleted — "re-upload replaces".
 */
export async function ingestPgnText(
  sourceId: string,
  text: string,
  options: { replaceMissing?: boolean; log?: Logger } = {},
): Promise<IngestSummary> {
  const log = options.log ?? (() => {});
  const source = await db.broadcastSource.findUniqueOrThrow({
    where: { id: sourceId },
    include: { tournament: { select: BROADCAST_TOURNAMENT_SELECT } },
  });
  const tournament = source.tournament;
  const isTeam = isTeamSystem(tournament.type);
  const linkKind: CandidateLinkKind = isTeam ? "boardPairing" : "pairing";
  // LiveChess can rewind moves; only that source may shrink a stored game.
  const allowShrink = source.kind === "LIVECHESS";

  const games = parseMultiGamePgn(text);
  const summary: IngestSummary = {
    parsedGames: games.length,
    created: 0,
    updated: 0,
    unchanged: 0,
    unmatched: 0,
    suggestedResults: 0,
    revisionBumped: false,
  };

  const matched = await matchGamesToRounds(tournament, games, {
    roundId: source.roundId,
    mapping: (source.boardMapping ?? null) as BoardMapping | null,
  });
  if (matched === null) {
    await db.broadcastSource.update({
      where: { id: sourceId },
      data: { lastPolledAt: new Date(), lastSeenAt: new Date(), lastError: "no rounds to ingest into" },
    });
    log("no rounds to ingest into");
    return summary;
  }

  const existing = await db.broadcastGame.findMany({ where: { sourceId } });
  const storedRow = new Map(existing.map((row) => [row.id, row]));
  const foreign = await db.broadcastGame.findMany({
    where: { round: { tournamentId: tournament.id }, sourceId: { not: sourceId } },
    select: { pairingId: true, boardPairingId: true, gameNo: true },
  });
  const claimedLinks = new Set<string>(foreign.map(linkOfRow).filter((x): x is string => x !== null));

  const allPlans: GameWritePlan = { creates: [], updates: [], unchanged: 0, usedRowIds: new Set() };

  for (const { id: roundId, results } of matched) {
    summary.unmatched += results.filter((r) => r.status === "UNMATCHED").length;

    const plan = planGameWrites(roundId, results, existing, linkKind, claimedLinks, allowShrink);
    allPlans.creates.push(...plan.creates);
    allPlans.updates.push(...plan.updates);
    allPlans.unchanged += plan.unchanged;
    for (const id of plan.usedRowIds) allPlans.usedRowIds.add(id);
  }

  const staleIds = options.replaceMissing
    ? existing.filter((row) => !allPlans.usedRowIds.has(row.id)).map((row) => row.id)
    : [];

  const now = new Date();
  const wrote = allPlans.creates.length > 0 || allPlans.updates.length > 0 || staleIds.length > 0;

  // Every round this batch writes under: the rounds games were grouped into
  // (creates, links) and the rounds of this source's existing rows (updates,
  // deletions, and the unchanged finished rows result suggestions read).
  const touchedRoundIds = [...new Set([...matched.map((m) => m.id), ...existing.map((row) => row.roundId)])];

  await db.$transaction(async (tx) => {
    // Round locks first (global lock order, src/lib/rounds/lock.ts): this
    // transaction writes BroadcastGame rows and result suggestions under
    // these rounds and updates the Tournament row last. With the rounds
    // locked first it serializes with every result writer of them — the
    // suggestion's open-submission re-check below sees a portal / kiosk
    // submission committed for the same game — and with the break-glass
    // paths that hold a round and the tournament row and then touch these
    // BroadcastGame rows (colour swap, pairing edit, round deletion).
    await lockRounds(tx, touchedRoundIds);
    for (const create of allPlans.creates) {
      await tx.broadcastGame.create({
        data: {
          ...create.data,
          sourceId,
          roundId: create.roundId,
          lastMoveAt: create.data.moveCount > 0 ? now : null,
          endedAt: endOf(create.data.status === "FINISHED", null, now),
          stateAt: now,
        },
      });
    }
    // What a delayed viewer is still shown (states.ts).
    await keepStates(tx, allPlans.updates.map((u) => storedRow.get(u.id)!), now);
    for (const update of allPlans.updates) {
      await tx.broadcastGame.update({
        where: { id: update.id },
        data: {
          ...update.data,
          ...(update.moveCountChanged ? { lastMoveAt: now } : {}),
          endedAt: endOf(update.data.status === "FINISHED", storedRow.get(update.id)!.endedAt, now),
          stateAt: now,
        },
      });
    }
    if (staleIds.length > 0) {
      await tx.broadcastGame.deleteMany({ where: { id: { in: staleIds } } });
    }

    // Result suggestions (opt-in, A3): a finished broadcast game whose linked
    // pairing has no result yet creates a PENDING ResultSubmission, flowing
    // through the existing arbiter confirmation queue — never auto-applied.
    // Pairing-linked games only: team board results have no submission queue
    // (ResultSubmission relates to Pairing), so team games are excluded.
    if (source.suggestResults && linkKind === "pairing") {
      // Unchanged-but-finished rows are included so that enabling the flag
      // takes effect on the next poll, not only for newly arriving results.
      const updatedIds = new Set(allPlans.updates.map((u) => u.id));
      const finished = [
        ...allPlans.creates.map((c) => c.data),
        ...allPlans.updates.map((u) => u.data),
        ...existing.filter(
          (row) => allPlans.usedRowIds.has(row.id) && !updatedIds.has(row.id),
        ),
      ].filter(
        (d): d is typeof d & { pairingId: string; resultTag: string } =>
          d.pairingId !== null && d.resultTag !== null && d.resultTag in GAME_RESULT_OF_TAG,
      );
      // A game of a Swiss encounter cannot be told from the pairing alone
      // (which of its games?): no suggestion, the arbiter enters it.
      for (const data of encounterConfigOf(tournament) ? [] : finished) {
        const pairing = await tx.pairing.findUnique({
          where: { id: data.pairingId! },
          select: { id: true, result: true, whitePlayerId: true, whitePlayer: PLAYER_SELECT, blackPlayer: PLAYER_SELECT },
        });
        if (!pairing || pairing.result !== "NOT_PLAYED") continue;
        // Authoritative under the round lock taken above (every
        // ResultSubmission creator takes it before its own re-check).
        const open = await tx.resultSubmission.findFirst({
          where: {
            pairingId: pairing.id,
            status: { in: ["PENDING", "CONFIRMED", "APPROVED"] },
          },
          select: { id: true },
        });
        if (open) continue;
        const claimed = GAME_RESULT_OF_TAG[data.resultTag!];
        await tx.resultSubmission.create({
          data: {
            claimedResult: isReversed(data.pgn, pairing) ? mirrorResultForColorSwap(claimed) : claimed,
            status: "PENDING",
            submittedByEmail: BROADCAST_SUBMIT_EMAIL_SENTINEL,
            submittedForPlayerId: pairing.whitePlayerId,
            pairingId: pairing.id,
          },
        });
        summary.suggestedResults += 1;
      }
    }

    await tx.broadcastSource.update({
      where: { id: sourceId },
      data: { lastPolledAt: now, lastSeenAt: now, interruptedAt: null, lastError: null },
    });
    if (wrote || source.interruptedAt !== null) {
      await tx.tournament.update({
        where: { id: tournament.id },
        data: { broadcastRevision: { increment: 1 } },
      });
    }
  }, ROUND_WRITE_TX);

  // The results entered meanwhile, and the ones to enter (outcomes.ts).
  await settleRecognised(tournament.id);

  summary.created = allPlans.creates.length;
  summary.updated = allPlans.updates.length;
  summary.unchanged = allPlans.unchanged;
  summary.revisionBumped = wrote || source.interruptedAt !== null;
  log(
    `ingested ${summary.parsedGames} games: +${summary.created} created, ` +
      `~${summary.updated} updated, ${summary.unchanged} unchanged, ` +
      `${summary.unmatched} unmatched` +
      (summary.suggestedResults > 0 ? `, ${summary.suggestedResults} results suggested` : "") +
      (staleIds.length > 0 ? `, -${staleIds.length} removed` : ""),
  );
  return summary;
}

/** The number of the last round with pairings. */
async function latestRoundWithGames(tournamentId: string, isTeam: boolean): Promise<number | null> {
  const query = {
    where: { round: { tournamentId } },
    orderBy: { round: { roundNumber: "desc" } },
    select: { round: { select: { roundNumber: true } } },
  } as const;
  const latest = isTeam ? await db.teamPairing.findFirst(query) : await db.pairing.findFirst(query);
  return latest?.round.roundNumber ?? null;
}
