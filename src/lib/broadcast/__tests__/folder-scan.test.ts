import { describe, expect, it } from "vitest";
import { batchesOf, boardOfFileName, emptyFolderState, fingerprint, scanFolder, sortedGames, textOf, type FolderFile } from "../folder-scan";
import { parseMultiGamePgn } from "../parse";

const MOVES = "1. e4 e5 2. Nf3 Nc6 3. Bb5 a6 4. Ba4 Nf6".split(" ");
const pgn = (board: number, plies: number, o: { round?: string; white?: string; black?: string; end?: string; moves?: string[] } = {}) => {
  const tokens: string[] = [];
  let n = 0;
  for (const t of o.moves ?? MOVES) {
    if (n >= plies) break;
    tokens.push(t);
    if (!/^\d+\.$/.test(t)) n++;
  }
  return `[Round "${o.round ?? "3"}"]\n[Board "${board}"]\n[White "${o.white ?? `White ${"ABCDEF"[board]}xx`}"]\n[Black "${o.black ?? `Black ${"ABCDEF"[board]}yy`}"]\n[Result "*"]\n\n${tokens.join(" ")} ${o.end ?? "*"}\n`;
};

let clock = 0;
const file = (name: string, content: string | Uint8Array | (() => never)): FolderFile => {
  const bytes = typeof content === "string" ? new TextEncoder().encode(content) : content;
  return { name, size: typeof bytes === "function" ? 1 : bytes.length, lastModified: ++clock, read: async () => (typeof bytes === "function" ? bytes() : bytes) };
};
const plies = (state: ReturnType<typeof emptyFolderState>) => sortedGames(state).map((g) => g.game.moveCount);

describe("scanFolder", () => {
  it("one file with every game: only the game with a new move counts as changed", async () => {
    const state = emptyFolderState();
    expect(await scanFolder(state, [file("games.pgn", pgn(1, 2) + "\n" + pgn(2, 2))], 1)).toHaveLength(2);
    const changed = await scanFolder(state, [file("games.pgn", pgn(1, 2) + "\n" + pgn(2, 3))], 2);
    expect(changed.map((k) => state.games.get(k)!.game.venueBoard)).toEqual([2]);
  });

  it("one file per board; files with the same size and time are not opened again", async () => {
    const state = emptyFolderState();
    const one = file("board-1.pgn", pgn(1, 2));
    expect(await scanFolder(state, [one, file("board-2.pgn", pgn(2, 1))], 1)).toHaveLength(2);
    let opened = 0;
    expect(await scanFolder(state, [{ ...one, read: async () => (opened++, new Uint8Array()) }], 2)).toEqual([]);
    expect(opened).toBe(0);
  });

  it("looks at PGN files only", async () => {
    const state = emptyFolderState();
    await scanFolder(state, [file("secret.txt", pgn(1, 2)), file("GAMES.PGN", pgn(2, 2))], 1);
    expect(sortedGames(state).map((g) => g.file)).toEqual(["GAMES.PGN"]);
  });

  it.each([
    ["cut inside the moves", (s: string) => s.slice(0, -9)],
    ["cut inside the tags", (s: string) => s.slice(0, 30)],
    ["emptied", () => ""],
  ])("a file %s keeps every move and is read again", async (_what, cut) => {
    const state = emptyFolderState();
    const full = pgn(1, 6);
    await scanFolder(state, [file("games.pgn", full)], 1);
    const half = file("games.pgn", cut(full));
    expect(await scanFolder(state, [half], 2)).toEqual([]);
    expect(await scanFolder(state, [half], 3)).toEqual([]);
    expect(plies(state)).toEqual([6]);
    // The finished write brings the next move.
    expect(await scanFolder(state, [file("games.pgn", pgn(1, 7))], 4)).toHaveLength(1);
    expect(plies(state)).toEqual([7]);
    expect(state.files.get("games.pgn")!.issue).toBeNull();
  });

  it("the games before the cut are taken at once", async () => {
    const state = emptyFolderState();
    await scanFolder(state, [file("games.pgn", pgn(1, 2) + "\n" + pgn(2, 4))], 1);
    const changed = await scanFolder(state, [file("games.pgn", pgn(1, 3) + "\n" + pgn(2, 5).slice(0, -6))], 2);
    expect(changed).toHaveLength(1);
    expect(plies(state)).toEqual([3, 4]);
    expect(state.files.get("games.pgn")!.issue).toBe("incomplete");
  });

  it("a file the software holds open is reported and tried again, a deleted one changes nothing", async () => {
    const state = emptyFolderState();
    await scanFolder(state, [file("games.pgn", pgn(1, 4))], 1);
    const locked = file("games.pgn", () => { throw new Error("NotReadableError"); });
    await scanFolder(state, [locked], 2);
    expect(state.files.get("games.pgn")).toMatchObject({ issue: "unreadable", retry: true });
    await scanFolder(state, [], 3);
    expect(plies(state)).toEqual([4]);
  });

  it("software without an end mark: the last game counts once the file has stopped changing", async () => {
    const state = emptyFolderState();
    const open = file("board1.pgn", pgn(1, 4, { end: "" }));
    expect(await scanFolder(state, [open], 1)).toEqual([]);
    expect(await scanFolder(state, [open], 2)).toHaveLength(1);
    expect(plies(state)).toEqual([4]);
  });

  it("the next game between the same two at the same board replaces the first, a takeback does not", async () => {
    const state = emptyFolderState();
    await scanFolder(state, [file("board1.pgn", pgn(1, 6))], 1);
    await scanFolder(state, [file("board1.pgn", pgn(1, 4))], 2);
    expect(plies(state)).toEqual([6]);
    expect(sortedGames(state)[0].shorter).toBe(true);
    expect(await scanFolder(state, [file("board1.pgn", pgn(1, 2, { moves: ["1.", "d4", "d5"] }))], 3)).toHaveLength(1);
    expect(plies(state)).toEqual([2]);
  });

  it("the same game in two files is one game, the longer one", async () => {
    const state = emptyFolderState();
    await scanFolder(state, [file("games.pgn", pgn(1, 3)), file("board-1.pgn", pgn(1, 4))], 1);
    expect(plies(state)).toEqual([4]);
  });

  it("an illegal move keeps the moves before it and names the error", async () => {
    const state = emptyFolderState();
    await scanFolder(state, [file("games.pgn", pgn(1, 9, { moves: ["1.", "e4", "e5", "2.", "Ke3"] }))], 1);
    expect(sortedGames(state)[0].game).toMatchObject({ moveCount: 2, error: expect.stringContaining("Ke3") });
  });

  it("reads Windows-1252 names and takes the board from the file name", async () => {
    const state = emptyFolderState();
    const latin = Uint8Array.from([...'[White "Müller"]\n[Black "Groß"]\n\n1. e4 *'].map((c) => c.charCodeAt(0)));
    await scanFolder(state, [file("Brett_07.pgn", latin)], 1);
    const [g] = sortedGames(state);
    expect(g.game).toMatchObject({ whiteName: "Müller", blackName: "Groß", venueBoard: 7 });
    expect(parseMultiGamePgn(textOf([g]))[0].venueBoard).toBe(7);
  });
});

it("board numbers in file names, fingerprints and batches", () => {
  expect(["board-5.pgn", "Brett 012.pgn", "games.pgn", "Springbrett.pgn"].map(boardOfFileName)).toEqual([5, 12, null, null]);
  expect(fingerprint("a")).not.toBe(fingerprint("b"));
  const games = [10, 10, 10].map((n) => ({ pgn: "x".repeat(n) })) as never[];
  expect(batchesOf(games, 25).map((b) => b.length)).toEqual([2, 1]);
});
