import { beforeEach, describe, expect, test, vi } from "vitest";
import type { GameResult } from "@/generated/prisma/client";

const rounds: { roundNumber: number; status: string; games: [string, string, string | null, GameResult][] }[] = [];
const held = vi.fn(async (): Promise<ReadonlySet<string>> => new Set());

vi.mock("@/lib/db", () => ({
  db: {
    round: {
      findMany: async ({ where }: { where: { status: { in: string[] } | string } }) =>
        rounds
          .filter((r) => (typeof where.status === "string" ? r.status === where.status : where.status.in.includes(r.status)))
          .map((r) => ({
            roundNumber: r.roundNumber,
            status: r.status,
            isManual: false,
            stage: null,
            pairings: r.games.map(([id, whitePlayerId, blackPlayerId, result]) => ({ id, whitePlayerId, blackPlayerId, result, encounterResults: null })),
            teamPairings: [],
          })),
    },
  },
}));
vi.mock("@/lib/broadcast/withheld", async (original) => ({ ...(await original<typeof import("@/lib/broadcast/withheld")>()), withheldResults: () => held() }));

import { LIVE_VIEW } from "@/lib/broadcast/view";
import { liveRounds } from "../live-rounds";
import { loadRankChanges, rankChangesOf } from "../rank-changes";
import { loadTableState } from "../table-state";

const swiss = { type: "SWISS", view: LIVE_VIEW } as const;

beforeEach(() => {
  rounds.length = 0;
  held.mockResolvedValue(new Set());
});

describe("liveRounds: what a round under way counts", () => {
  const game = (id: string, result: GameResult, black: string | null = `${id}b`) => ({ id, whitePlayerId: `${id}w`, blackPlayerId: black, result });

  test("entered results count, an open game is neither a game nor an unplayed round", () => {
    const [round] = liveRounds([{ status: "IN_PROGRESS", pairings: [game("1", "WHITE_WIN"), game("2", "NOT_PLAYED")] }]);
    expect(round.pairings.map((p) => p.id)).toEqual(["1"]);
    expect([...round.openIds!]).toEqual(["2w", "2b"]);
  });

  test("a bye of a paired Swiss round counts at once, in a schedule only with the first result", () => {
    const paired = [{ status: "PAIRED", pairings: [game("1", "NOT_PLAYED"), game("2", "BYE", null)] }];
    expect(liveRounds(paired, { scheduled: () => false })).toHaveLength(1);
    expect(liveRounds(paired, { scheduled: () => true })).toHaveLength(0);
  });

  test("a finished round keeps an unplayed game as it is", () => {
    const round = { status: "COMPLETED", pairings: [game("1", "WHITE_WIN"), game("2", "NOT_PLAYED")] };
    expect(liveRounds([round])).toEqual([round]);
  });

  test("a result held back is an open game, even when the round is over", () => {
    const [round] = liveRounds([{ status: "COMPLETED", pairings: [game("1", "WHITE_WIN"), game("2", "BLACK_WIN")] }], { withheld: new Set(["2"]) });
    expect(round.pairings.map((p) => p.id)).toEqual(["1"]);
    expect([...round.openIds!]).toEqual(["2w", "2b"]);
  });
});

describe("loadTableState: where the table stands", () => {
  test("nothing played: no table", async () => {
    rounds.push({ roundNumber: 1, status: "PAIRED", games: [["a", "p1", "p2", "NOT_PLAYED"]] });
    const state = await loadTableState("t1", undefined, { ...swiss, type: "ROUND_ROBIN", rrMode: "STANDARD" });
    expect(state.at()).toBeNull();
  });

  test("a round under way: how many games are over, measured against the round before", async () => {
    rounds.push(
      { roundNumber: 1, status: "COMPLETED", games: [["a", "p1", "p2", "WHITE_WIN"]] },
      { roundNumber: 2, status: "IN_PROGRESS", games: [["b", "p2", "p1", "DRAW"], ["c", "p3", "p4", "NOT_PLAYED"], ["d", "p5", null, "BYE"]] },
    );
    const state = await loadTableState("t1", undefined, swiss);
    expect(state.rounds).toEqual([{ roundNumber: 1 }, { roundNumber: 2 }]);
    expect(state.at()).toMatchObject({ round: 2, open: { round: 2, done: 1, total: 2 }, before: 1 });
    // An earlier round stays what it was.
    expect(state.at(1)).toMatchObject({ round: 1, open: null, live: undefined, before: null });
  });

  test("the last result closes the round: no interim table any more", async () => {
    rounds.push(
      { roundNumber: 1, status: "COMPLETED", games: [["a", "p1", "p2", "WHITE_WIN"]] },
      { roundNumber: 2, status: "COMPLETED", games: [["b", "p2", "p1", "DRAW"]] },
    );
    expect((await loadTableState("t1", undefined, swiss)).at()).toMatchObject({ round: 2, open: null, live: undefined, before: 1 });
  });

  test("with a delay a finished round is still under way for the public", async () => {
    rounds.push({ roundNumber: 1, status: "COMPLETED", games: [["a", "p1", "p2", "WHITE_WIN"], ["b", "p3", "p4", "BLACK_WIN"]] });
    held.mockResolvedValue(new Set(["b"]));
    const at = (await loadTableState("t1", undefined, swiss)).at();
    expect(at).toMatchObject({ round: 1, open: { round: 1, done: 1, total: 2 }, before: null });
    expect([...at!.live!.withheld]).toEqual(["b"]);
  });

  test("a bracket is ranked by its decided rounds only", async () => {
    rounds.push(
      { roundNumber: 1, status: "COMPLETED", games: [["a", "p1", "p2", "WHITE_WIN"]] },
      { roundNumber: 2, status: "IN_PROGRESS", games: [["b", "p1", "p3", "WHITE_WIN"]] },
    );
    expect((await loadTableState("t1", undefined, { ...swiss, type: "KNOCKOUT" })).rounds).toEqual([{ roundNumber: 1 }]);
  });
});

describe("changes of place", () => {
  const rows = (...ids: string[]) => ids.map((id, i) => ({ id, rank: i + 1 }));

  test("up is positive, no change and a newcomer say nothing", () => {
    expect([...rankChangesOf(rows("c", "b", "a", "new"), rows("a", "b", "c"), (r) => r.id)]).toEqual([["c", 2], ["a", -2]]);
  });

  test("without a finished round before there is nothing to compare", async () => {
    const after = vi.fn();
    expect((await loadRankChanges(rows("a"), null, (r) => r.id, after)).size).toBe(0);
    expect(after).not.toHaveBeenCalled();
  });
});
