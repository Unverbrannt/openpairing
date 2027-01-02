import { boardKey, gamesOnShow, LIVE_GAP, LIVE_PAD, liveLayout, nextSlots, NO_SLOTS, PROJECTOR_LIVE_DEFAULTS, readProjectorLive, STACKED_EXTRA, type LiveGame, type LiveSlots } from "../projector-live";

const game = (board: number, over: Partial<LiveGame> = {}): LiveGame => ({ id: `g${board}`, board, match: null, status: "LIVE", endedAt: null, ...over });
const games = (n: number) => Array.from({ length: n }, (_, i) => game(i + 1));
const turns = (onShow: LiveGame[], live: { slots: number; fixed: string[] }, n: number): string[][] => {
  let s: LiveSlots = nextSlots(NO_SLOTS, onShow, live, false);
  const seen = [s.ids];
  for (let i = 0; i < n; i++) seen.push((s = nextSlots(s, onShow, live, true)).ids);
  return seen;
};

describe("nextSlots", () => {
  it("4 places, one fixed game: only the other three change", () => {
    const seen = turns(games(9), { slots: 4, fixed: ["5"] }, 4);
    for (const ids of seen) {
      expect(ids).toHaveLength(4);
      expect(ids[0]).toBe("g5");
      expect(new Set(ids).size).toBe(4);
    }
    expect(seen.slice(0, 4).map((ids) => ids.slice(1))).toEqual([["g1", "g2", "g3"], ["g4", "g6", "g7"], ["g8", "g9", "g1"], ["g2", "g3", "g4"]]);
  });

  it("every game has its turn", () => {
    expect(new Set(turns(games(11), { slots: 4, fixed: [] }, 2).flat()).size).toBe(11);
  });

  it("all places fixed, or no more games than places: nothing changes", () => {
    for (const live of [{ slots: 2, fixed: ["3", "1"] }, { slots: 8, fixed: [] }]) {
      const seen = turns(games(5), live, 3);
      expect(new Set(seen.map(String)).size).toBe(1);
    }
    expect(turns(games(5), { slots: 2, fixed: ["3", "1", "4"] }, 0)[0]).toEqual(["g3", "g1"]);
  });

  it("a game that left is replaced in its place, the others stay", () => {
    const live = { slots: 3, fixed: [] };
    const first = nextSlots(NO_SLOTS, games(6), live, false);
    expect(first.ids).toEqual(["g1", "g2", "g3"]);
    const next = nextSlots(first, games(6).filter((g) => g.id !== "g2"), live, false);
    expect(next.ids).toEqual(["g1", "g4", "g3"]);
    // Asked again without a turn, nothing moves.
    expect(nextSlots(next, games(6).filter((g) => g.id !== "g2"), live, false)).toEqual(next);
  });

  it("a fixed game that left gives its place to the next", () => {
    const live = { slots: 2, fixed: ["1"] };
    const s = nextSlots(NO_SLOTS, games(4), live, false);
    // In its place, so the other board does not move.
    expect(nextSlots(s, games(4).slice(1), live, false).ids).toEqual(["g3", "g2"]);
  });

  it("the settings work at once: more and fewer places", () => {
    const s = nextSlots(NO_SLOTS, games(6), { slots: 2, fixed: [] }, false);
    expect(nextSlots(s, games(6), { slots: 4, fixed: [] }, false).ids).toEqual(["g1", "g2", "g3", "g4"]);
    expect(nextSlots(s, games(6), { slots: 1, fixed: [] }, false).ids).toEqual(["g1"]);
  });

  it("nothing to show", () => expect(nextSlots(NO_SLOTS, [], { slots: 4, fixed: ["1"] }, true).ids).toEqual([]));
});

describe("gamesOnShow", () => {
  const ended = game(1, { status: "FINISHED", endedAt: "2027-01-02T12:00:00.000Z" });
  const at = (time: string) => gamesOnShow([ended, game(2)], 5, Date.parse(`2027-01-02T${time}Z`)).map((g) => g.id);
  it("a finished board stays for the chosen minutes, then leaves", () => {
    expect(at("12:04:59")).toEqual(["g1", "g2"]);
    expect(at("12:05:00")).toEqual(["g2"]);
  });
  it("a running one never leaves", () => expect(at("23:59:59")).toEqual(["g2"]));
});

describe("liveLayout", () => {
  it.each([[1840, 980], [1230, 640], [990, 690], [1560, 1110]])("fits every number of boards into %i × %i", (width, height) => {
    for (const count of [1, 2, 3, 4, 6, 8, 12]) {
      const l = liveLayout(count, width, height);
      expect(l.columns * l.rows).toBeGreaterThanOrEqual(count);
      expect(l.columns * l.cell.width + (l.columns - 1) * LIVE_GAP).toBeLessThanOrEqual(width);
      expect(l.rows * l.cell.height + (l.rows - 1) * LIVE_GAP).toBeLessThanOrEqual(height);
      expect(l.board * (l.form === "stacked" ? 1 + STACKED_EXTRA : 1)).toBeLessThanOrEqual(l.cell.height - 2 * LIVE_PAD);
      expect(l.board).toBeGreaterThan(100);
    }
  });
  it("fewer games: larger boards", () => {
    const sizes = [8, 4, 2, 1].map((n) => liveLayout(n, 1840, 980).board);
    expect(sizes).toEqual([...sizes].sort((a, b) => a - b));
    expect(sizes[3]).toBeGreaterThan(sizes[0] * 2);
  });
});

it("names a board the same in every round", () => {
  expect([boardKey({ board: 7, match: null }), boardKey({ board: 3, match: 2 }), boardKey({ board: null, match: null })]).toEqual(["7", "2.3", null]);
});

it("reads stored settings, and the defaults for anything else", () => {
  expect(readProjectorLive('{"slots":2,"fixed":["1"]}')).toEqual({ ...PROJECTOR_LIVE_DEFAULTS, slots: 2, fixed: ["1"] });
  for (const bad of [null, "", "x", '{"slots":99}']) expect(readProjectorLive(bad)).toEqual(PROJECTOR_LIVE_DEFAULTS);
});
