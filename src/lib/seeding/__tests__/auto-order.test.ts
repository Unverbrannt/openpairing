import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => {
  const d = {
    tournament: { findUnique: vi.fn(), updateMany: vi.fn() },
    round: { count: vi.fn() },
    player: { findMany: vi.fn(), update: vi.fn() },
    clubTournament: { count: vi.fn() },
    $queryRaw: vi.fn(async () => []),
    $transaction: vi.fn(),
  };
  d.$transaction.mockImplementation(async (run: (tx: typeof d) => unknown) => run(d));
  return d;
});
vi.mock("@/lib/db", () => ({ db }));

import { keepStartingOrder, rankChanges } from "../auto-order";

const p = (id: string, rating: number, startingRank: number, more: object = {}) => ({ id, name: id, title: null, ratingNational: rating, ratingInternational: 0, startingRank, active: true, ...more });

beforeEach(() => {
  vi.clearAllMocks();
  db.tournament.findUnique.mockResolvedValue({ type: "SWISS", sortStartRankAuto: true, sortingDisplay: "NATIONAL_RATING", externalSource: null });
  db.round.count.mockResolvedValue(0);
  db.clubTournament.count.mockResolvedValue(0);
  db.player.findMany.mockResolvedValue([p("a", 2000, 1), p("b", 1800, 2), p("new", 2200, 3)]);
});

describe("the starting order", () => {
  it("moves everybody behind a stronger new entry", () => {
    expect(rankChanges([p("a", 2000, 1), p("b", 1800, 2), p("new", 2200, 3)], "NATIONAL_RATING")).toEqual([
      { id: "new", rank: 1 },
      { id: "a", rank: 2 },
      { id: "b", rank: 3 },
    ]);
  });

  it("sorts by title, then by name, and puts withdrawn players last", () => {
    const list = [p("gone", 2500, 1, { active: false }), p("zoe", 2000, 2), p("adam", 2000, 3), p("fm", 2000, 4, { title: "FM" })];
    expect(rankChanges(list, "NATIONAL_RATING").map((c) => c.id)).toEqual(["fm", "adam", "zoe", "gone"].filter((id) => list.find((x) => x.id === id)!.startingRank !== ["fm", "adam", "zoe", "gone"].indexOf(id) + 1));
  });
});

describe("keepStartingOrder", () => {
  it("writes the changed numbers and returns them", async () => {
    expect([...(await keepStartingOrder("t"))]).toEqual([["new", 1], ["a", 2], ["b", 3]]);
    expect(db.player.update).toHaveBeenCalledTimes(3);
  });

  it.each([
    ["an order set by hand", { sortStartRankAuto: false }],
    ["a mirrored file", { externalSource: "SWT" }],
    ["a team tournament", { type: "SWISS_TEAM" }],
  ])("leaves %s alone", async (_, more) => {
    db.tournament.findUnique.mockResolvedValue({ type: "SWISS", sortStartRankAuto: true, sortingDisplay: "NATIONAL_RATING", externalSource: null, ...more });
    expect((await keepStartingOrder("t")).size).toBe(0);
    expect(db.player.update).not.toHaveBeenCalled();
  });

  it("is frozen once round 1 is paired, also when that happens while it waits", async () => {
    db.round.count.mockResolvedValue(1);
    expect((await keepStartingOrder("t")).size).toBe(0);
    db.round.count.mockResolvedValueOnce(0).mockResolvedValueOnce(1);
    expect((await keepStartingOrder("t")).size).toBe(0);
    expect(db.player.update).not.toHaveBeenCalled();
  });

  it("never fails its caller", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    db.tournament.findUnique.mockRejectedValue(new Error("gone"));
    expect((await keepStartingOrder("t")).size).toBe(0);
    expect(log).toHaveBeenCalled();
    log.mockRestore();
  });
});
