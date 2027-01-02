import { contradicts, endOf, isOver, nextAnsweredTag, shownResult } from "../outcome";
import { parseMultiGamePgn, RESULT_AGAINST_BOARD } from "../parse";

const facts = (resultTag: string | null, officialTag: string | null = null, answeredTag: string | null = null) => ({ resultTag, officialTag, answeredTag });

describe("the end of a game", () => {
  it("comes with the PGN's result or the one entered, never otherwise", () => {
    expect(isOver(facts(null))).toBe(false);
    expect(isOver(facts("1-0"))).toBe(true);
    expect(isOver(facts(null, "1/2-1/2"))).toBe(true);
  });
  it("is taken back with the entered result, also while the PGN still names one", () => {
    const answered = nextAnsweredTag(facts("1-0", "1-0"));
    expect(isOver(facts("1-0", null, answered))).toBe(false);
    // A new result of the PGN ends it again.
    expect(isOver(facts("1/2-1/2", null, answered))).toBe(true);
    expect(nextAnsweredTag(facts(null, null, "1-0"))).toBeNull();
  });
  it("shows the entered result before the PGN's, and says where they differ", () => {
    expect(shownResult({ status: "FINISHED", resultTag: "1-0", officialTag: "0-1" })).toBe("0-1");
    expect(shownResult({ status: "LIVE", resultTag: "1-0", officialTag: null })).toBeNull();
    expect(contradicts(facts("1-0", "0-1"))).toBe(true);
    expect(contradicts(facts(null, "0-1"))).toBe(false);
  });
  it("keeps its moment", () => {
    const [a, b] = [new Date(1), new Date(2)];
    expect([endOf(true, null, b), endOf(true, a, b), endOf(false, a, b)]).toEqual([b, a, null]);
  });
});

describe("the result on the board", () => {
  const one = (moves: string, result = "*") => parseMultiGamePgn(`[White "A"]\n[Black "B"]\n[Result "${result}"]\n\n${moves} ${result}\n`)[0];
  const FOOL = "1. f3 e5 2. g4 Qh4#";
  const STALE = "1. e3 a5 2. Qh5 Ra6 3. Qxa5 h5 4. h4 Rah6 5. Qxc7 f6 6. Qxd7+ Kf7 7. Qxb7 Qd3 8. Qxb8 Qh7 9. Qxc8 Kg6 10. Qe6";
  it("mate and stalemate end a game whose PGN names no result", () => {
    expect(one(FOOL)).toMatchObject({ resultTag: "0-1", error: null });
    expect(one(STALE)).toMatchObject({ resultTag: "1/2-1/2", error: null });
    expect(one("1. e4 e5").resultTag).toBeNull();
  });
  it("a PGN that says something else is reported", () => {
    expect(one(FOOL, "1-0").error).toContain(RESULT_AGAINST_BOARD);
    expect(one(FOOL, "0-1").error).toBeNull();
  });
});
