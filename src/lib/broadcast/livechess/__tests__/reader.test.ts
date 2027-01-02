import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { parseMultiGamePgn } from "../../parse";
import { parseLiveChessAddress } from "../address";
import { livegamePgn } from "../pgn";
import { asFolderFiles, LiveChessReader, probeLiveChess, type LiveChessDeps, type LiveChessSocket } from "../reader";

const REAL = join(__dirname, "../../__tests__/fixtures/real/dgt-livechess-ws");
/** The game of both recordings. */
const expected = { white: "Weiss, Anna", black: "Schwarz, Ben", board: 1, moves: ["e4", "e5", "Nf3", "Nc6"] };
const frames = readFileSync(join(REAL, "session-2.2.11.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l) as { from: string; message: Record<string, unknown> });
const files = JSON.parse(readFileSync(join(REAL, "service-2.2.11.json"), "utf8")) as Record<string, string>;

const noFetch: LiveChessDeps["fetch"] = () => Promise.reject(new Error("no fetch expected"));
const noSocket: LiveChessDeps["socket"] = () => {
  throw new Error("no socket expected");
};

/** A LiveChess that answers each call as the recorded one did, `feed` being sent after the subscription. */
function recorded() {
  const calls: string[] = [];
  const socket: LiveChessSocket & { feed: Record<string, unknown> } = {
    feed: structuredClone(frames.at(-1)!.message),
    onopen: null,
    onmessage: null,
    onerror: null,
    onclose: null,
    close: vi.fn(),
    send(text) {
      const { id, call, param } = JSON.parse(text) as { id: number; call: string; param: unknown };
      calls.push(call);
      const asked = frames.find((f) => f.from === "client" && f.message.call === call && (call === "session" || JSON.stringify(f.message.param) === JSON.stringify(param)))!;
      const answer = frames.find((f) => f.from === "livechess" && f.message.response !== "feed" && f.message.id === asked.message.id)!;
      queueMicrotask(() => {
        socket.onmessage?.({ data: JSON.stringify({ ...answer.message, id }) });
        if (call === "subscribe") socket.onmessage?.({ data: JSON.stringify(socket.feed) });
      });
    },
  };
  const open = vi.fn(() => {
    queueMicrotask(() => socket.onopen?.());
    return socket;
  });
  return { socket, open, calls };
}

const check = (pgn: string) => {
  const [game] = parseMultiGamePgn(pgn);
  expect(game).toMatchObject({ whiteName: expected.white, blackName: expected.black, venueBoard: expected.board, sanMoves: expected.moves, error: null });
  return game;
};

describe("LiveChessReader against what LiveChess 2.2.11 sent", () => {
  it("reads the viewer's address over the WebSocket, and keeps the connection", async () => {
    const { open, calls, socket } = recorded();
    const reader = new LiveChessReader(parseLiveChessAddress("http://localhost:1982/liveviewer/index.html")!, { fetch: noFetch, socket: open });
    const read = await reader.read();
    expect(open).toHaveBeenCalledWith("ws://localhost:1982/api/v1.0");
    expect(calls[0]).toBe("session");
    expect(read.tournaments).toHaveLength(1);
    expect(read.games).toHaveLength(1);
    check(read.games[0].pgn);

    // A move comes by itself; the next look shows it without another subscription.
    const [game] = socket.feed.param as { moves: string[] }[];
    game.moves.push("Bb5 5396+12");
    socket.onmessage?.({ data: JSON.stringify(socket.feed) });
    const again = (await reader.read()).games[0].pgn;
    expect(parseMultiGamePgn(again)[0]).toMatchObject({ moveCount: expected.moves.length + 1, whiteClockSec: 5396 });
    expect(open).toHaveBeenCalledTimes(1);
    expect(calls.filter((c) => c === "subscribe")).toHaveLength(1);
  });

  it("connects again after the connection was lost", async () => {
    const first = recorded();
    const second = recorded();
    const open = vi.fn().mockImplementationOnce(first.open).mockImplementationOnce(second.open);
    const reader = new LiveChessReader(parseLiveChessAddress("localhost:1982")!, { fetch: noFetch, socket: open });
    await reader.read();
    first.socket.onclose?.();
    await expect(reader.read()).rejects.toThrow();
    expect((await reader.read()).games).toHaveLength(1);
  });

  it("reads the web service's files, a missing game file left out", async () => {
    const fetch = vi.fn(async (url: string) => {
      const text = files[url.split("/service/x/")[1]];
      return new Response(text ?? "", { status: text === undefined ? 404 : 200 });
    });
    const reader = new LiveChessReader(parseLiveChessAddress("http://localhost:1982/service/x/")!, { fetch, socket: noSocket });
    const { games } = await reader.read();
    expect(games.map((g) => g.name)).toEqual(["round-1/game-1.pgn"]);
    check(games[0].pgn);
    fetch.mockImplementation(async (url) => new Response(url.endsWith("tournament.json") ? '{"rounds":[{"count":2,"live":1}]}' : "", { status: url.endsWith("tournament.json") ? 200 : 404 }));
    expect((await reader.read()).games).toEqual([]);
  });

  it("gives both addresses' game the same players, board and moves", async () => {
    const viewer = await new LiveChessReader(parseLiveChessAddress("localhost")!, { fetch: noFetch, socket: recorded().open }).read();
    expect(check(viewer.games[0].pgn).sanMoves).toEqual(check(files["round-1/game-1.pgn"]).sanMoves);
  });

  it("says that nothing answers", async () => {
    const socket = { send: vi.fn(), close: vi.fn(), onopen: null, onmessage: null, onerror: null, onclose: null } as LiveChessSocket;
    const answer = probeLiveChess(parseLiveChessAddress("192.168.1.9")!, { fetch: noFetch, socket: () => (queueMicrotask(() => socket.onerror?.()), socket) });
    expect(await answer).toEqual({ ok: false, error: "LiveChess not reachable" });
  });
});

describe("livegamePgn", () => {
  const players = { nr: 3, white: { fname: "Ann", lname: "O\"Neil", fideid: 123 }, black: { lname: "Berg" } };

  it("writes clocks, result and a drawn Chess960 position", () => {
    const text = livegamePgn("Open", 2, players, { chess960: 0, moves: ["e4 3661+5", "e5 59+1"], result: "WHITEWIN" });
    expect(text).toContain('[Round "2.3"]');
    expect(text).toContain('[White "O\\"Neil, Ann"]');
    expect(text).toContain('[WhiteFideId "123"]');
    expect(text).toContain("{[%clk 1:01:01]} e5 {[%clk 0:00:59]} 1-0");
    expect(text).toContain('[FEN "bbqnnrkr/');
  });

  it("is a game without moves before the first one", () => {
    expect(parseMultiGamePgn(livegamePgn("Open", 1, players, undefined))[0]).toMatchObject({ moveCount: 0, resultTag: null, venueBoard: 3 });
  });
});

it("names a changed game of the same length another file state", () => {
  const [a] = asFolderFiles([{ name: "round-1/game-1.pgn", pgn: "1. e4 *" }]);
  const [b] = asFolderFiles([{ name: "round-1/game-1.pgn", pgn: "1. d4 *" }]);
  expect(a.size).toBe(b.size);
  expect(a.lastModified).not.toBe(b.lastModified);
});
