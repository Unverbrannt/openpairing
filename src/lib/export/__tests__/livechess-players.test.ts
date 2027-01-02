import { parsePgn } from "chessops/pgn";
import { listPairs, playerListFileName, playerListPgn, type ListedPlayer } from "../livechess-players";

const player = (n: number): ListedPlayer => ({ name: `Spieler, ${n}`, title: n === 1 ? "GM" : null, fideId: n % 2 ? `100${n}` : null, elo: n === 3 ? null : 2000 - n });

describe("players for LiveChess", () => {
  it.each([2, 3, 8, 9])("every one of %i players is in the file", (n) => {
    const games = [...parsePgn(playerListPgn("Open", Array.from({ length: n }, (_, i) => player(i + 1))))];
    expect(games).toHaveLength(Math.ceil(n / 2));
    const names = games.flatMap((g) => [g.headers.get("White"), g.headers.get("Black")]);
    expect(new Set(names)).toEqual(new Set(Array.from({ length: n }, (_, i) => `Spieler, ${i + 1}`)));
    for (const g of games) {
      expect(g.headers.get("White")).not.toBe(g.headers.get("Black"));
      expect(g.headers.get("Result")).toBe("*");
      expect(g.moves.children).toEqual([]);
    }
  });

  it("pairs 1 with 2, 3 with 4, the last of an odd number with one used before", () => {
    expect(listPairs([1, 2, 3, 4, 5])).toEqual([[1, 2], [3, 4], [5, 1]]);
    expect(listPairs([1])).toEqual([]);
  });

  it("writes what is known, leaves out what is not, and says what the file is", () => {
    const [first, second] = parsePgn(playerListPgn("Open", [1, 2, 3, 4].map(player)));
    expect(Object.fromEntries(first.headers)).toMatchObject({ Round: "1.1", WhiteTitle: "GM", WhiteElo: "1999", WhiteFideId: "1001" });
    expect(first.headers.has("BlackFideId")).toBe(false);
    expect(second.headers.get("Round")).toBe("1.2");
    expect(second.headers.has("WhiteElo")).toBe(false);
    expect(first.headers.get("Event")).toMatch(/Spielerliste, keine Auslosung/);
    expect(playerListFileName("Öffentliches Open 2027")).toMatch(/_Spielerliste_keine-Auslosung\.pgn$/);
  });
});
