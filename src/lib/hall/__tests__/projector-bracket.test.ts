import { bracketView, type BracketView, type MatchViewRound } from "@/lib/knockout/match-view";
import { bracketPages, branch } from "../projector-bracket";

const HD = { width: 1866, height: 960 };

/** A single elimination of `size` players, the first `done` rounds won by White. */
function bracket(size: number, done: number): BracketView {
  const rounds: MatchViewRound[] = [];
  let field = Array.from({ length: size }, (_, i) => ({ id: `p${i}`, name: `Player ${i}`, seed: i + 1 }));
  for (let r = 0; r <= done && field.length > 1; r++) {
    const over = r < done;
    rounds.push({
      roundNumber: r + 1,
      status: over ? "COMPLETED" : "PAIRED",
      koBracketType: "WINNER",
      koRoundIndex: r,
      koTiebreakStage: null,
      koParentRoundNumber: null,
      koManualResolutions: null,
      games: Array.from({ length: field.length / 2 }, (_, i) => ({ id: `g${r}-${i}`, boardNumber: i + 1, result: over ? "WHITE_WIN" : "ONGOING", koBracketSlot: i + 1, koMatchNumber: 1, white: field[2 * i], black: field[2 * i + 1] })),
    } as MatchViewRound);
    field = field.filter((_, i) => i % 2 === 0);
  }
  return bracketView(rounds, { koTotalRounds: Math.log2(size), doubleElimination: false, thirdPlaceMatch: false });
}
const keysOf = (pages: ReturnType<typeof bracketPages>) => pages.map((p) => p.layout.columns.flatMap((c) => c.matches.map((m) => m.match.key)));

describe("bracketPages", () => {
  it.each([4, 8, 16])("shows %i players as one tree", (size) => {
    const pages = bracketPages(bracket(size, 0), HD);
    expect(pages).toHaveLength(1);
    expect(keysOf(pages)[0]).toHaveLength(size - 1);
  });

  it.each([32, 64, 128])("shows %i players in parts nobody is missing from, each large enough", (size) => {
    const pages = bracketPages(bracket(size, 0), HD);
    expect(pages.length).toBeGreaterThan(1);
    expect(new Set(keysOf(pages).flat()).size).toBe(size - 1);
    for (const p of pages) {
      expect(p.scale * 13).toBeGreaterThanOrEqual(HD.height * 0.018);
      expect(p.layout.width * p.scale).toBeLessThanOrEqual(HD.width + 1);
      expect(p.layout.height * p.scale).toBeLessThanOrEqual(HD.height + 1);
    }
  });

  it("leaves out rounds that are over before it cuts the tree", () => {
    const pages = bracketPages(bracket(32, 2), HD);
    expect(pages).toHaveLength(1);
    expect(pages[0].layout.columns[0].matches.length).toBeLessThan(16);
  });

  it("ends on a tiny screen", () => {
    expect(bracketPages(bracket(16, 0), { width: 10, height: 10 }).length).toBeGreaterThan(0);
  });
});

it("a branch keeps the matches leading to one match, and their lines", () => {
  const { columns } = bracket(16, 0).sections[0];
  const part = branch(columns.slice(0, 3), 1);
  expect(part.map((c) => c.matches.length)).toEqual([4, 2, 1]);
  expect(part.map((c) => c.next)).toEqual([[0, 0, 1, 1], [0, 0], [null]]);
  expect(part[2].matches[0]).toBe(columns[2].matches[1]);
});
