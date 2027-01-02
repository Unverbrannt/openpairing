// Match parsed games to pairings. Strategy: manual mapping, then FIDE IDs,
// then the names of both players, then the venue's Board tag + offset. A
// player's FIDE ID comes before the name everywhere: equal IDs are the same
// person however the name is spelled, different IDs are two people. The Elo
// helps where the names do not settle it: between two pairings of the same
// names, and for a name that is only nearly the same. Anything ambiguous, and every game
// with the colours the other way round, becomes UNMATCHED — a game is never
// guessed silently; the arbiter resolves it in the manual-match table.

import { gameNumberHint } from "./parse";
import type {
  BoardMapping,
  CandidatePairing,
  MatchResult,
  ParsedGame,
  UnmatchedReason,
} from "./types";

export const CHESS960_SP_MISMATCH = "chess960-sp-mismatch";

interface Context {
  byId: Map<string, CandidatePairing>;
  byBoard: Map<number, CandidatePairing[]>;
  candidates: CandidatePairing[];
  mapping: BoardMapping | null;
  /** How many games of the batch name a venue board (and game number). */
  venueBoardCounts: Map<string, number>;
  /** Candidates an earlier game of the batch has. */
  claimed: Set<string>;
}

/** Board and game number together: the games of one match share their board. */
const boardKey = (game: ParsedGame): string => `${game.venueBoard}:${gameNumberHint(game.tags) ?? ""}`;

/**
 * Match every parsed game against the round's candidate pairings.
 * Each candidate is claimed at most once; results keep the input game order.
 */
export function matchGames(
  parsed: ParsedGame[],
  candidates: CandidatePairing[],
  mapping: BoardMapping | null = null,
): MatchResult[] {
  // One board can have several games: a knockout match plays all of its games there.
  const byBoard = new Map<number, CandidatePairing[]>();
  for (const c of candidates) byBoard.set(c.boardNumber, [...(byBoard.get(c.boardNumber) ?? []), c]);

  // Venue boards reported by more than one game are unusable for board-based
  // matching (covers the duplicate-boards producer anomaly).
  const venueBoardCounts = new Map<string, number>();
  for (const game of parsed) {
    if (game.venueBoard !== null) {
      venueBoardCounts.set(boardKey(game), (venueBoardCounts.get(boardKey(game)) ?? 0) + 1);
    }
  }

  const ctx: Context = { byId: new Map(candidates.map((c) => [c.id, c])), byBoard, candidates, mapping, venueBoardCounts, claimed: new Set() };
  return parsed.map((game) => {
    const result = matchOne(game, ctx);
    if (result.status === "MATCHED" && result.pairingId) {
      if (ctx.claimed.has(result.pairingId)) {
        return unmatched(game, "pairing-already-matched");
      }
      ctx.claimed.add(result.pairingId);
      const own = ctx.byId.get(result.pairingId)!;
      const siblings = own.matchKey ? candidates.filter((c) => c.matchKey === own.matchKey && c.id !== own.id).map((c) => c.id) : [];
      if (siblings.length > 0) return { ...result, siblings };
    }
    return result;
  });
}

function matchOne(game: ParsedGame, ctx: Context): MatchResult {
  const venueBoardUsable = game.venueBoard !== null && ctx.venueBoardCounts.get(boardKey(game)) === 1;

  // 1. Manual venue-board mapping set by the arbiter wins outright.
  if (venueBoardUsable && ctx.mapping?.manual) {
    const targetId = ctx.mapping.manual[String(game.venueBoard)];
    if (targetId !== undefined) {
      const candidate = ctx.byId.get(targetId);
      return candidate
        ? matched(game, candidate, "manual")
        : unmatched(game, "no-candidate");
    }
  }

  // 2. Both players by their FIDE IDs, whatever the board says.
  const byFideId = matchByPlayers(game, ctx, "fide");
  if (byFideId) return byFideId;

  // 3. Both players by their names: the venue may number its boards as it likes.
  const byNames = matchByPlayers(game, ctx, "names");
  if (byNames && (byNames.status === "MATCHED" || !venueBoardUsable)) return byNames;
  if (game.venueBoard !== null && !venueBoardUsable) return unmatched(game, "duplicate-venue-board");

  // 4. Venue board + offset — but never against the players' explicit veto.
  if (venueBoardUsable) {
    const here = ctx.byBoard.get(game.venueBoard! + (ctx.mapping?.offset ?? 0)) ?? [];
    const straight = here.filter((c) => fits(game, c, "straight"));
    if (straight.length > 0) return pickGame(game, straight, ctx, "board");
    const candidate = gameAtBoard(game, here, ctx);
    if (candidate && candidate.blackName !== null) {
      if (here.some((c) => fits(game, c, "reversed"))) return unmatched(game, "colors-reversed");
      if (playersContradict(game, candidate)) return unmatched(game, "board-name-conflict");
      return matched(game, candidate, "board");
    }
  }

  if (byNames) return byNames;

  if (game.venueBoard === null && (!game.whiteName || !game.blackName)) {
    return unmatched(game, "no-board-or-names");
  }
  return unmatched(game, "no-candidate");
}

/** The game played at a board now, when the players do not tell: by its number, else the first without a result. */
function gameAtBoard(game: ParsedGame, here: CandidatePairing[], ctx: Context): CandidatePairing | undefined {
  if (here.length < 2) return here[0];
  const hint = gameNumberHint(game.tags);
  return (
    (hint !== null ? here.find((c) => c.gameNo === hint) : undefined) ??
    here.find((c) => !c.decided && !ctx.claimed.has(c.id)) ??
    here[here.length - 1]
  );
}

/** The pairing both players fit; null when none does. `fide`: only by their FIDE IDs. */
function matchByPlayers(game: ParsedGame, ctx: Context, via: "fide" | "names"): MatchResult | null {
  const pool =
    via === "names"
      ? ctx.candidates
      : fideIdOf(game, "White") && fideIdOf(game, "Black")
        ? ctx.candidates.filter((c) => normalFideId(c.whiteFideId) && normalFideId(c.blackFideId))
        : [];
  const straight = pool.filter((c) => fits(game, c, "straight"));
  if (straight.length > 0) return pickGame(game, straight, ctx, via);
  return pool.some((c) => fits(game, c, "reversed")) ? unmatched(game, "colors-reversed") : null;
}

/**
 * The game among those the players fit. Several games of the same two players
 * are told apart by the game number ("3.2"), else by the result already
 * entered, else the first open one is it. Two different pairings that fit
 * equally well are ambiguous.
 */
function pickGame(game: ParsedGame, all: CandidatePairing[], ctx: Context, via: "fide" | "board" | "names"): MatchResult {
  const byElo = all.filter((c) => sameElo(eloOf(game, "White"), c.whiteElos) && sameElo(eloOf(game, "Black"), c.blackElos));
  const fitting = byElo.length > 0 ? byElo : all;
  const first = fitting[0];
  const hint = gameNumberHint(game.tags);
  const match = first.matchKey ? ctx.candidates.filter((c) => c.matchKey === first.matchKey) : [first];
  if (match.length === 1 && fitting.length === 1) return matched(game, first, via);
  if (fitting.some((c) => c !== first && (c.matchKey === undefined || c.matchKey !== first.matchKey))) {
    return unmatched(game, "ambiguous-names");
  }
  const named = match.find((c) => c.gameNo === hint);
  if (named && fitting.includes(named)) return matched(game, named, via);
  // "3.2" on board 2 may also be a venue that repeats the board number there.
  if (named && hint !== game.venueBoard) return unmatched(game, "colors-reversed");
  const free = fitting.filter((c) => !ctx.claimed.has(c.id));
  const entered = game.resultTag ? free.find((c) => c.decided && c.resultTag === game.resultTag) : undefined;
  return matched(game, entered ?? free.find((c) => !c.decided) ?? free[0] ?? first, via);
}

// --- Players -----------------------------------------------------------------

const normalFideId = (id: string | null | undefined): string | null => {
  const digits = id?.trim().replace(/^0+/, "") ?? "";
  return /^\d+$/.test(digits) ? digits : null;
};

/** What a game says about its players. */
type GamePlayers = Pick<ParsedGame, "tags" | "whiteName" | "blackName">;

const fideIdOf = (game: GamePlayers, side: "White" | "Black"): string | null => normalFideId(game.tags[`${side}FideId`]);

const eloOf = (game: GamePlayers, side: "White" | "Black"): number | null => {
  const elo = Number(game.tags[`${side}Elo`]);
  return Number.isInteger(elo) && elo > 0 ? elo : null;
};
const sameElo = (elo: number | null, known: readonly number[] | undefined): boolean => elo !== null && !!known?.includes(elo);

type Same = "same" | "other" | "unknown";

interface Seat {
  name: string | null;
  fideId: string | null;
}

function samePlayer(a: Seat & { elo: number | null }, b: Seat & { elos?: readonly number[] }): Same {
  if (a.fideId && b.fideId) return a.fideId === b.fideId ? "same" : "other";
  // "?" and "-" stand for a name left out.
  if (!a.name || !b.name || !/\p{L}/u.test(a.name)) return "unknown";
  return namesMatch(a.name, b.name) || (sameElo(a.elo, b.elos) && namesNearlyMatch(a.name, b.name)) ? "same" : "other";
}

/** White and Black of the game against the pairing, as paired or with the colours changed over. */
export function comparePlayers(
  game: GamePlayers,
  pairing: Pick<CandidatePairing, "whiteName" | "blackName" | "whiteFideId" | "blackFideId" | "whiteElos" | "blackElos">,
  colours: "straight" | "reversed",
): [Same, Same] {
  const white = { name: pairing.whiteName, fideId: normalFideId(pairing.whiteFideId), elos: pairing.whiteElos };
  const black = { name: pairing.blackName, fideId: normalFideId(pairing.blackFideId), elos: pairing.blackElos };
  const [first, second] = colours === "straight" ? [white, black] : [black, white];
  return [
    samePlayer({ name: game.whiteName, fideId: fideIdOf(game, "White"), elo: eloOf(game, "White") }, first),
    samePlayer({ name: game.blackName, fideId: fideIdOf(game, "Black"), elo: eloOf(game, "Black") }, second),
  ];
}

function fits(game: ParsedGame, candidate: CandidatePairing, colours: "straight" | "reversed"): boolean {
  return candidate.blackName !== null && comparePlayers(game, candidate, colours).every((s) => s === "same");
}

/** Whether a linked game was played with the colours the other way round. */
export function coloursReversed(
  game: GamePlayers,
  pairing: Pick<CandidatePairing, "whiteName" | "blackName" | "whiteFideId" | "blackFideId">,
): boolean {
  return (
    comparePlayers(game, pairing, "reversed").every((s) => s === "same") &&
    !comparePlayers(game, pairing, "straight").every((s) => s === "same")
  );
}

/** The pairing at the board is not this game's: a player is somebody else. One misspelled name beside a right one is not. */
function playersContradict(game: ParsedGame, candidate: CandidatePairing): boolean {
  const sides = comparePlayers(game, candidate, "straight");
  if (sides.every((s) => s === "other")) return true;
  return sides.some((side, i) => {
    if (side !== "other") return false;
    const [name, here, fideId, fideHere] =
      i === 0
        ? [game.whiteName, candidate.whiteName, fideIdOf(game, "White"), candidate.whiteFideId]
        : [game.blackName, candidate.blackName, fideIdOf(game, "Black"), candidate.blackFideId];
    return (fideId !== null && normalFideId(fideHere) !== null) || !namesNearlyMatch(name ?? "", here ?? "");
  });
}

function matched(game: ParsedGame, candidate: CandidatePairing, via: MatchResult["via"]): MatchResult {
  const warnings: string[] = [];
  if (
    candidate.chess960Sp != null &&
    game.chess960Sp !== null &&
    game.chess960Sp !== candidate.chess960Sp
  ) {
    warnings.push(CHESS960_SP_MISMATCH);
  }
  return { game, status: "MATCHED", pairingId: candidate.id, via, reason: null, warnings };
}

function unmatched(game: ParsedGame, reason: UnmatchedReason): MatchResult {
  return { game, status: "UNMATCHED", pairingId: null, via: null, reason, warnings: [] };
}

// --- Name matching -----------------------------------------------------------

/**
 * Fuzzy person-name comparison: diacritics/case-insensitive, tolerates
 * "Lastname, Firstname" ↔ "Firstname Lastname" and abbreviated given names
 * ("Carlsen, M." ↔ "Magnus Carlsen"). Requires at least one full token to
 * agree exactly, and every token of the shorter name to be accounted for.
 */
export function namesMatch(a: string, b: string): boolean {
  const ta = nameTokens(a);
  const tb = nameTokens(b);
  if (ta.length === 0 || tb.length === 0) return false;

  const [shorter, longer] = ta.length <= tb.length ? [ta, tb] : [tb, ta];

  if (!shorter.some((t) => t.length > 1 && longer.includes(t))) return false;

  const remaining = [...longer];
  for (const token of shorter) {
    const idx = remaining.findIndex(
      (other) =>
        other === token ||
        (token.length === 1 && other.startsWith(token)) ||
        (other.length === 1 && token.startsWith(other)),
    );
    if (idx === -1) return false;
    remaining.splice(idx, 1);
  }
  return true;
}

/** One part of the name the same but for a letter or two. Only together with the same Elo, or the board and the other player. */
export function namesNearlyMatch(a: string, b: string): boolean {
  const long = (name: string) => nameTokens(name).filter((t) => t.length > 2);
  return long(a).some((x) => long(b).some((y) => distance(x, y) <= (Math.min(x.length, y.length) > 5 ? 2 : 1)));
}

/** Letters to change, add or leave out (Levenshtein). */
function distance(a: string, b: string): number {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(next[j - 1] + 1, row[j] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    row = next;
  }
  return row[b.length];
}

/** "Müller", "Mueller" and "Muller" are one name, as are "Groß" and "Gross", "Øst" and "Oest". */
function nameTokens(name: string): string[] {
  return name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/ß/g, "ss")
    .replace(/æ/g, "a")
    .replace(/[øœ]/g, "o")
    .replace(/ł/g, "l")
    .replace(/([aou])e/g, "$1")
    .split(/[\s,.'’-]+/)
    .filter(Boolean)
    .sort();
}
