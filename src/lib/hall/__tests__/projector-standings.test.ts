import type { KioskStandingsSnapshot } from "@/lib/kiosk/types";
import { pagedTable } from "../projector-layout";
import { projectorStandings } from "../projector-standings";

const base = { tournamentName: "T", ratedFide: false, fideRatingType: "STANDARD", updatedAt: "" };
const tb = ["A", "B", "C", "D"].map((type) => ({ type, abbreviation: type }));
const row = (n: number) => ({ rank: n, playerId: `p${n}`, name: `P ${n}`, rating: n === 2 ? 0 : 2000, score: 2.5, tiebreaks: tb.map((c) => ({ type: c.type, value: 1 })), withdrawn: n === 3 });
const make = (s: object) => projectorStandings({ ...base, ...s } as unknown as KioskStandingsSnapshot, (g) => `Gruppe ${g}`);

describe("projectorStandings", () => {
  it("players: points and the first three tiebreaks", () => {
    const s = make({ variant: "individual", round: 3, tiebreakColumns: tb, rows: [row(1), row(2), row(3)] });
    expect(s.round).toBe(3);
    expect(s.columns.map((c) => (c.kind === "tiebreak" ? c.type : c.kind))).toEqual(["score", "A", "B", "C"]);
    expect(s.rows[0]).toMatchObject({ rank: 1, values: [2.5, 1, 1, 1], rating: 2000 });
    expect(s.rows[1]).toMatchObject({ rating: null });
    expect(s.rows[2]).toMatchObject({ withdrawn: true });
  });
  it("the points are no tiebreak column of their own again", () => {
    const all = [{ type: "POINTS", abbreviation: "P" }, ...tb];
    const s = make({ variant: "individual", round: 3, tiebreakColumns: all, rows: [{ ...row(1), tiebreaks: [{ type: "POINTS", value: 2.5 }, { type: "A", value: 7 }, { type: "B", value: 8 }, { type: "C", value: 9 }] }] });
    expect(s.columns.map((c) => (c.kind === "tiebreak" ? c.type : c.kind))).toEqual(["score", "A", "B", "C"]);
    expect(s.rows[0]).toMatchObject({ values: [2.5, 7, 8, 9] });
  });
  it("teams: match points, board points", () => {
    const s = make({ variant: "team", round: 1, tiebreakColumns: tb, rows: [{ rank: 1, teamId: "t", name: "Team", averageRating: 1999.6, matchPoints: 2, gamePoints: 3.5, tiebreaks: [], zone: "PROMOTION" }] });
    expect(s.columns.slice(0, 2).map((c) => c.kind)).toEqual(["mp", "gp"]);
    expect(s.rows[0]).toMatchObject({ values: [2, 3.5], rating: 2000, zone: "PROMOTION" });
  });
  it("groups: a heading each; one round number only where they agree", () => {
    const group = (groupName: string, completedRounds: number) => ({ groupName, completedRounds, totalRounds: 3, rows: [row(1)], tiebreakColumns: [] });
    expect(make({ variant: "wam", groups: [group("1", 2), group("2", 2)] })).toMatchObject({ round: 2, rows: [{ kind: "group", name: "Gruppe 1" }, { kind: "row" }, { name: "Gruppe 2" }, {}] });
    expect(make({ variant: "wam", groups: [group("1", 2), group("2", 1)] }).round).toBeNull();
    expect(make({ variant: "wam", groups: [] })).toMatchObject({ round: null, rows: [] });
  });
  it("the places after all stages once they are final", () => {
    expect(make({ variant: "individual", round: 3, tiebreakColumns: tb, rows: [row(1)], finalRanking: [{ rank: 1, entrantId: "x", name: "X", exitStageName: "F" }] })).toMatchObject({ columns: [], rows: [{ id: "x", values: [] }] });
  });
});

describe("pagedTable", () => {
  const rows = (n: number) => Array.from({ length: n }, (_, id) => ({ kind: "row", id }));
  it.each([1, 12, 50, 230, 500])("%i rows: all there, readable, inside the screen", (n) => {
    const { pages, layout } = pagedTable(rows(n), [8], 18, 1866, 960, 26);
    expect(pages.flat()).toEqual(rows(n));
    expect(layout.fontSize).toBeGreaterThanOrEqual(26);
    for (const p of pages) expect(p.length).toBeLessThanOrEqual(layout.rows * layout.columns);
    expect((layout.rows + 1) * layout.fontSize * 1.25).toBeLessThanOrEqual(960);
  });
});
