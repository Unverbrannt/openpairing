import { describe, expect, it } from "vitest";
import { pgnTimeControl } from "../pgn-time-control";

describe("pgnTimeControl", () => {
  it.each([
    ["90+30", "5400+30"],
    ["15 + 10", "900+10"],
    ["3+2", "180+2"],
    ["90/40+30+30", "40/5400+30:1800+30"],
    ["90/40+30", "40/5400:1800"],
    ["90 Min/40 Züge + 30 Min", "40/5400:1800"],
    ["90min + 30s/Zug", "5400+30"],
    ["90 Min. + 30 Sek. pro Zug", "5400+30"],
    ["90 Min. plus 30 Sek.", "5400+30"],
    ["90'+30''", "5400+30"],
    ["20 min", "1200"],
  ])("%s → %s", (text, tag) => expect(pgnTimeControl(text)).toBe(tag));

  it.each([null, "", "nach Absprache", "alle/0,5", "all/12Min.", "RAPID", "900+10", "5+5+5"])("leaves %s out", (text) => expect(pgnTimeControl(text)).toBeNull());
});
