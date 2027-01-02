import { describe, expect, it } from "vitest";
import { candidatesFromIndividualRound, candidatesFromTeamRound, type IndividualPairingRow } from "@/lib/broadcast/candidates";
import { matchGames } from "@/lib/broadcast/match";
import { parseMultiGamePgn } from "@/lib/broadcast/parse";
import type { CandidatePairing } from "@/lib/broadcast/types";
import { ENCOUNTER_DEFAULTS, type EncounterConfig } from "@/lib/encounter/config";
import { gameFiles, gamePgn, pgnFileStem, roundPgn, type PgnExportGame, type PgnExportRound } from "../pgn-export";

const person = (name: string, fideId: string | null = null, elo: number | null = null) => ({ name, fideId, elo });
const game = (g: Partial<PgnExportGame> = {}): PgnExportGame => ({
  board: 1,
  gameNo: null,
  white: person("Müller, Jörg", "4600001", 2100),
  black: person("Çelik, Ömer"),
  result: null,
  date: new Date("2027-01-09T09:00:00Z"),
  timeControl: "5400+30",
  startFen: null,
  recorded: null,
  ...g,
});
const round = (games: PgnExportGame[]): PgnExportRound => ({ event: "Stadtmeisterschaft Köln", site: "Köln", round: 3, games });

const exportOf = (candidates: CandidatePairing[], ids = true): PgnExportRound =>
  round(
    candidates
      .filter((c) => c.blackName !== null)
      .map((c) => game({ board: c.boardNumber, gameNo: c.gameNo ?? null, white: person(c.whiteName, ids ? (c.whiteFideId ?? null) : null), black: person(c.blackName!, ids ? (c.blackFideId ?? null) : null) })),
  );
/** The arbiter's software adds the moves. */
const withMoves = (pgn: string): string => pgn.replace(/^\*$/gm, "1. e4 e5 2. Nf3 Nc6 *");
const linksOf = (pgn: string, candidates: CandidatePairing[]) => matchGames(parseMultiGamePgn(pgn), candidates).map((r) => r.pairingId ?? r.reason);

describe("gamePgn", () => {
  it("writes every header, without the unknown optional ones", () => {
    const pgn = gamePgn(round([]), game());
    for (const line of ['[Event "Stadtmeisterschaft Köln"]', '[Site "Köln"]', '[Date "2027.01.09"]', '[Round "3"]', '[Board "1"]', '[White "Müller, Jörg"]', '[Black "Çelik, Ömer"]', '[Result "*"]', '[WhiteElo "2100"]', '[WhiteFideId "4600001"]', '[TimeControl "5400+30"]'])
      expect(pgn).toContain(line);
    expect(pgn).not.toMatch(/BlackElo|BlackFideId|FEN/);
    expect(pgn.trimEnd().endsWith("\n*")).toBe(true);
  });

  it("keeps the moves recorded so far and ends with the official result", () => {
    const pgn = gamePgn(round([]), game({ result: "1/2-1/2", recorded: '[White "x"]\n[Black "y"]\n[Result "1-0"]\n\n1. e4 { [%clk 1:30:00] } e5 1-0' }));
    expect(pgn).toContain("1. e4 { [%clk 1:30:00] } e5 1/2-1/2");
    expect(pgn).toContain('[White "Müller, Jörg"]');
  });

  it("gives a quoted name and a Chess960 start back", () => {
    const fen = "bbqnnrkr/pppppppp/8/8/8/8/PPPPPPPP/BBQNNRKR w HFhf - 0 1";
    const [parsed] = parseMultiGamePgn(gamePgn(round([]), game({ white: person('Meier "Max" \\'), startFen: fen })));
    expect(parsed.whiteName).toBe('Meier "Max" \\');
    expect(parsed.tags["Variant"]).toBe("Chess960");
    expect(parsed.chess960Sp).toBe(0);
  });

  it("names an unknown day and place as PGN does", () => {
    const pgn = gamePgn({ ...round([]), site: null }, game({ date: null, timeControl: null }));
    expect(pgn).toContain('[Date "????.??.??"]');
    expect(pgn).toContain('[Site "?"]');
    expect(pgn).not.toContain("TimeControl");
  });
});

describe("the files", () => {
  it("are named by tournament, round and board", () => {
    expect(pgnFileStem("Stadtmeisterschaft Köln", 3, null)).toBe("Stadtmeisterschaft-Koeln_Runde3");
    expect(pgnFileStem("Cup", 3, [5])).toBe("Cup_Runde3_Brett5");
    expect(pgnFileStem("Cup", 3, [5, 7])).toBe("Cup_Runde3_Bretter5-7");
  });

  it("never repeat a name", () => {
    const names = gameFiles(round([game(), game({ gameNo: 1 }), game({ gameNo: 2 }), game(), game({ board: 120 })])).map((f) => f.fileName);
    expect(new Set(names).size).toBe(5);
    expect(names[2]).toBe("Stadtmeisterschaft-Koeln_Runde3_Brett001_Partie2.pgn");
  });
});

describe("an exported round with moves added finds its pairings again", () => {
  const tournament = { chess960: false, chess960Mode: "TOURNAMENT" as const, chess960Sp: null };
  const seat = (id: string, name: string, fideId: string | null = null) => ({ id, name, fideId });
  const row = (n: number, more: Partial<IndividualPairingRow> = {}): IndividualPairingRow => ({
    id: `p${n}`, boardNumber: n, result: "NOT_PLAYED", chess960Sp: null,
    whitePlayer: seat(`w${n}`, `Weiß ${"ABCDEFGH"[n]}lpha, Jörg`, `10${n}`), blackPlayer: seat(`b${n}`, `Schwarz ${"ABCDEFGH"[n]}eta, Zoë`, `20${n}`), ...more,
  });

  it.each([true, false])("an ordinary round (FIDE IDs: %s), the bye left out", (ids) => {
    const candidates = candidatesFromIndividualRound(tournament, { chess960Sp: null }, [row(1), row(2), row(3, { blackPlayer: null }), row(4)]);
    const pgn = roundPgn(exportOf(candidates, ids));
    expect(parseMultiGamePgn(pgn)).toHaveLength(3);
    expect(linksOf(withMoves(pgn), candidates)).toEqual(["p1", "p2", "p4"]);
  });

  it("an encounter of several games: 3.1, 3.2, … with the colours changing", () => {
    const config: EncounterConfig = { games: 4, mode: "FIXED_GAMES", drawsAllowed: true, pointsWin: 1, pointsDraw: 0.5, pointsLoss: 0, scoring: ENCOUNTER_DEFAULTS.encounterScoring } as unknown as EncounterConfig;
    const candidates = candidatesFromIndividualRound(tournament, { chess960Sp: null }, [row(1), row(2)], config);
    const pgn = roundPgn(exportOf(candidates));
    const games = parseMultiGamePgn(pgn);
    expect(games.map((g) => `${g.tags["Board"]} ${g.tags["Round"]} ${g.tags["WhiteFideId"]}`)).toEqual(["1 3.1 101", "1 3.2 201", "1 3.3 101", "1 3.4 201", "2 3.1 102", "2 3.2 202", "2 3.3 102", "2 3.4 202"]);
    expect(linksOf(withMoves(pgn), candidates)).toEqual(["p1", "p1#2", "p1#3", "p1#4", "p2", "p2#2", "p2#3", "p2#4"]);
  });

  it("a knockout match whose games are pairings of their own", () => {
    const second = row(1, { id: "p1b", koMatchNumber: 2, whitePlayer: row(1).blackPlayer!, blackPlayer: row(1).whitePlayer });
    const candidates = candidatesFromIndividualRound(tournament, { chess960Sp: null }, [row(1, { koMatchNumber: 1 }), second, row(2, { koMatchNumber: 1 })]);
    const pgn = roundPgn(exportOf(candidates));
    expect(parseMultiGamePgn(pgn).map((g) => g.tags["Round"])).toEqual(["3.1", "3.2", "3"]);
    expect(linksOf(withMoves(pgn), candidates)).toEqual(["p1", "p1b", "p2"]);
  });

  it("a team round: the boards count through the matches", () => {
    const board = (m: number, n: number) => ({ ...row(m * 2 + n), id: `m${m}b${n}`, boardNumber: n });
    const candidates = candidatesFromTeamRound(tournament, { chess960Sp: null }, [{ id: "m1", boardPairings: [board(1, 1), board(1, 2)] }, { id: "m2", boardPairings: [board(2, 1), board(2, 2)] }]);
    const pgn = roundPgn(exportOf(candidates));
    expect(parseMultiGamePgn(pgn).map((g) => g.venueBoard)).toEqual([1, 2, 3, 4]);
    expect(linksOf(withMoves(pgn), candidates)).toEqual(["m1b1", "m1b2", "m2b1", "m2b2"]);
  });
});
