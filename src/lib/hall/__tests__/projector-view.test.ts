import { describe, expect, it } from "vitest";
import { PROJECTOR_DEFAULTS, readProjectorSettings, shownView, type ProjectorSettings } from "../projector-view";

const START = Date.parse("2027-01-02T14:00:00Z");
const clock = { round: 2, startsAt: new Date(START).toISOString(), graceMinutes: 30, pausedAt: null };
const games = [{ moveCount: 0 }];
const set = (s: Partial<ProjectorSettings>): ProjectorSettings => ({ ...PROJECTOR_DEFAULTS, ...s });

describe("shownView", () => {
  it.each(["pairings", "live", "both"] as const)("shows %s as chosen", (view) => {
    expect(shownView(set({ view }), { round: 2, clock: null, now: null, games })).toBe(view);
  });

  it("stays with the pairings while no game is broadcast", () => {
    expect(shownView(set({ view: "live" }), { round: 2, clock, now: START, games: [] })).toBe("pairings");
    expect(shownView(set({ view: "auto" }), { round: 2, clock, now: START + 1000, games: [] })).toBe("pairings");
  });

  it("shows the standings and the bracket without any game; no bracket, no tree", () => {
    const state = { round: 2, clock, now: START, games: [] };
    expect(shownView(set({ view: "standings" }), state)).toBe("standings");
    expect(shownView(set({ view: "bracket" }), { ...state, hasBracket: true })).toBe("bracket");
    expect(shownView(set({ view: "bracket" }), state)).toBe("pairings");
  });

  it("changes when the round starts", () => {
    const auto = set({ view: "auto", then: "both" });
    expect(shownView(auto, { round: 2, clock, now: START - 1000, games })).toBe("pairings");
    expect(shownView(auto, { round: 2, clock, now: START, games })).toBe("both");
    expect(shownView(auto, { round: 2, clock, now: START + 7_200_000, games })).toBe("both");
  });

  it("changes the chosen minutes and seconds before", () => {
    const auto = set({ view: "auto", leadMinutes: 2, leadSeconds: 30 });
    expect(shownView(auto, { round: 2, clock, now: START - 151_000, games })).toBe("pairings");
    expect(shownView(auto, { round: 2, clock, now: START - 150_000, games })).toBe("live");
  });

  it("waits while the clock is stopped before the start", () => {
    const stopped = { ...clock, pausedAt: new Date(START - 60_000).toISOString() };
    expect(shownView(set({ view: "auto" }), { round: 2, clock: stopped, now: START + 60_000, games })).toBe("pairings");
  });

  it("goes by the first move where the round has no clock", () => {
    const auto = set({ view: "auto" });
    for (const c of [null, { ...clock, round: 1 }]) {
      expect(shownView(auto, { round: 2, clock: c, now: START + 1, games })).toBe("pairings");
      expect(shownView(auto, { round: 2, clock: c, now: START + 1, games: [{ moveCount: 0 }, { moveCount: 1 }] })).toBe("live");
    }
  });
});

it("reads stored settings, whatever was stored", () => {
  expect(readProjectorSettings(null)).toEqual(PROJECTOR_DEFAULTS);
  expect(readProjectorSettings("nonsense")).toEqual(PROJECTOR_DEFAULTS);
  expect(readProjectorSettings("null")).toEqual(PROJECTOR_DEFAULTS);
  expect(readProjectorSettings('{"view":"both","rows":12,"seconds":0}')).toEqual({ ...PROJECTOR_DEFAULTS, view: "both", rows: 12 });
});
