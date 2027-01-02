import { describe, expect, it } from "vitest";
import { looksLikeLiveChess, parseLiveChessAddress, withTournament } from "../address";

const ID = "1254a99d-df9f-46b3-8300-701d8450d37c";

describe("parseLiveChessAddress", () => {
  it.each([
    ["http://localhost:1982/liveviewer/index.html", "http://localhost:1982", null, true],
    [`http://localhost:1982/service/${ID}/`, "http://localhost:1982", `http://localhost:1982/service/${ID}`, true],
    [`http://localhost:1982/service/${ID}/index.html`, "http://localhost:1982", `http://localhost:1982/service/${ID}`, true],
    ["localhost", "http://localhost:1982", null, true],
    ["127.0.0.1:1982", "http://127.0.0.1:1982", null, true],
    ["ws://192.168.1.50:1982/api/v1.0", "http://192.168.1.50:1982", null, false],
    ["192.168.1.50", "http://192.168.1.50:1982", null, false],
    ["https://club.example/live/open", "https://club.example", "https://club.example/live/open", false],
  ])("%s", (input, base, service, local) => {
    expect(parseLiveChessAddress(input)).toEqual({ base, service, tournament: null, local });
  });

  it.each(["", "two words", "host:notaport", "host:99999", "ftp://host", "http://me:secret@localhost:1982"])("refuses %j", (input) => {
    expect(parseLiveChessAddress(input)).toBeNull();
  });

  it("keeps the chosen tournament in the address", () => {
    expect(parseLiveChessAddress(withTournament("localhost:1982", ID))).toMatchObject({ tournament: ID, service: null });
  });

  it("does not take a host that only starts like this computer for it", () => {
    expect(parseLiveChessAddress("http://localhost.example:1982")?.local).toBe(false);
    expect(parseLiveChessAddress("http://127.0.0.1.example:1982")?.local).toBe(false);
  });
});

it("recognizes a LiveChess address pasted as a PGN address", () => {
  expect(looksLikeLiveChess("http://localhost:1982/liveviewer/index.html")).toBe(true);
  expect(looksLikeLiveChess(`http://localhost:1982/service/${ID}/`)).toBe(true);
  expect(looksLikeLiveChess("https://lichess.org/api/broadcast/round/x.pgn")).toBe(false);
});
