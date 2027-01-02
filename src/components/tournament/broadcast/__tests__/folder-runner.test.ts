import { describe, expect, it, vi } from "vitest";
import type { FolderFile } from "@/lib/broadcast/folder-scan";
import type { ApiResult } from "@/lib/client/api-fetch";
import { FolderRunner, playersKey, type RunnerDeps } from "../folder-runner";

const OK: ApiResult<undefined> = { ok: true, status: 200, data: undefined };
const refused = (status: number, code?: string): ApiResult<undefined> => ({ ok: false, status, error: "no", details: undefined, body: { code } });
const pgn = (board: number, moves: string) => `[Round "1"]\n[Board "${board}"]\n[White "W${board}"]\n[Black "B${board}"]\n\n${moves}`;

function setup(push: RunnerDeps["push"] = async () => OK, sent: Record<string, string> = {}) {
  const disk = new Map<string, string>();
  let clock = 0;
  const pushed: string[] = [];
  const save = vi.fn();
  const list = async (): Promise<FolderFile[]> => [...disk].map(([name, text]) => ({ name, size: text.length, lastModified: text.length, read: async () => new TextEncoder().encode(text) }));
  const deps: RunnerDeps = { list, save, now: () => clock, push: async (text) => (pushed.push(text), push(text)) };
  return { disk, pushed, save, deps, runner: new FolderRunner(deps, sent), advance: (ms: number) => void (clock += ms) };
}

describe("FolderRunner", () => {
  it("sends only the game that changed", async () => {
    const s = setup();
    s.disk.set("1.pgn", pgn(1, "1. e4 *")).set("2.pgn", pgn(2, "1. d4 *"));
    expect((await s.runner.look())?.sent).toBe(true);
    expect((await s.runner.look())?.sent).toBe(false);
    s.disk.set("2.pgn", pgn(2, "1. d4 d5 *"));
    await s.runner.look();
    expect(s.pushed).toHaveLength(2);
    expect(s.pushed[1]).toContain("d5");
    expect(s.pushed[1]).not.toContain("W1");
  });

  it("does not send a file cut off in the middle", async () => {
    const s = setup();
    s.disk.set("1.pgn", pgn(1, "1. e4 e5 2. Nf3 Nc6 *"));
    await s.runner.look();
    s.disk.set("1.pgn", pgn(1, "1. e4 e"));
    await s.runner.look();
    s.disk.set("1.pgn", "");
    await s.runner.look();
    expect(s.pushed).toHaveLength(1);
    expect([...s.runner.state.games.values()][0].game.moveCount).toBe(4);
  });

  it("keeps what the server did not take and sends it at the next look", async () => {
    let down = true;
    const s = setup(async () => {
      if (down) throw new TypeError("offline");
      return OK;
    });
    s.disk.set("1.pgn", pgn(1, "1. e4 *"));
    expect((await s.runner.look())?.problem).toBe("offline");
    down = false;
    // After a failure not at once.
    expect(await s.runner.look()).toBeNull();
    s.advance(10_000);
    expect(await s.runner.look()).toEqual({ sent: true, problem: null });
  });

  it("goes on after a reload without sending everything again", async () => {
    const sent: Record<string, string> = {};
    const first = setup(undefined, sent);
    first.disk.set("1.pgn", pgn(1, "1. e4 *"));
    await first.runner.look();
    const second = setup(undefined, { ...sent });
    second.disk.set("1.pgn", pgn(1, "1. e4 *"));
    await second.runner.look();
    expect(second.pushed).toHaveLength(0);
  });

  it("offers an unmatched game again every 30 seconds", async () => {
    const s = setup();
    s.disk.set("1.pgn", pgn(1, "1. e4 *"));
    await s.runner.look();
    for (const ms of [40_000, 5_000, 30_000]) {
      s.advance(ms);
      s.runner.offerAgain(new Set([playersKey("W1", "B1")]));
      await s.runner.look();
    }
    expect(s.pushed).toHaveLength(3);
  });

  it.each([
    [refused(409, "SOURCE_PAUSED"), "paused"],
    [refused(401), "refused"],
    [refused(404), "refused"],
    [refused(500), "offline"],
  ])("tells why a push was not taken", async (answer, problem) => {
    const s = setup(async () => answer);
    s.disk.set("1.pgn", pgn(1, "1. e4 *"));
    expect((await s.runner.look())?.problem).toBe(problem);
  });

  it("says every few seconds that it is there, while nothing changes", async () => {
    const s = setup();
    const alive = vi.fn(async () => OK);
    Object.assign(s.deps, { alive, seconds: 0.5 });
    s.disk.set("1.pgn", pgn(1, "1. e4 *"));
    for (let i = 0; i < 40; i++) {
      await s.runner.look();
      s.advance(500);
    }
    expect(s.pushed).toHaveLength(1);
    expect(alive).toHaveBeenCalledTimes(2);
  });

  it("tells a missing folder from a missing permission", async () => {
    const s = setup();
    s.deps.list = () => Promise.reject(new DOMException("", "NotFoundError"));
    expect((await s.runner.look())?.problem).toBe("folderGone");
    s.advance(10_000);
    s.deps.list = () => Promise.reject(new DOMException("", "NotAllowedError"));
    expect((await s.runner.look())?.problem).toBe("permission");
  });
});
