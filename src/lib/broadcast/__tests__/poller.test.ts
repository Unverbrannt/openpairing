import { describe, it, expect, vi, beforeEach, afterAll } from "vitest";

vi.mock("@/lib/db", () => ({
  db: {
    broadcastSource: { findMany: vi.fn(), update: vi.fn() },
    jobRun: { create: vi.fn(), update: vi.fn() },
  },
}));

vi.mock("../fetch-pgn", async () => {
  const actual = await vi.importActual<typeof import("../fetch-pgn")>("../fetch-pgn");
  return { ...actual, fetchPgn: vi.fn() };
});

// Who was seen when: seen.ts, its own tests.
vi.mock("../seen", () => ({ sourceSeen: vi.fn(), markInterrupted: vi.fn(async () => 0) }));
vi.mock("../ingest", () => ({
  ingestPgnText: vi.fn(),
}));

const liveChess = vi.hoisted(() => ({ read: vi.fn(), close: vi.fn(), opened: vi.fn() }));
vi.mock("../livechess/reader", () => ({
  platformLiveChess: {},
  LiveChessReader: class {
    constructor(address: { base: string }) {
      liveChess.opened(address.base);
    }
    read = liveChess.read;
    close = liveChess.close;
  },
}));

import { db } from "@/lib/db";
import { fetchPgn, BroadcastFetchError } from "../fetch-pgn";
import { ingestPgnText } from "../ingest";
import { stopBroadcastPoller, tick } from "../poller";
import { sourceSeen } from "../seen";

const mockFindMany = vi.mocked(db.broadcastSource.findMany);
const mockUpdate = vi.mocked(db.broadcastSource.update);
const mockJobRunCreate = vi.mocked(db.jobRun.create);
const mockJobRunUpdate = vi.mocked(db.jobRun.update);
const mockFetchPgn = vi.mocked(fetchPgn);
const mockIngest = vi.mocked(ingestPgnText);

// Each test uses its own source id(s) so the module-level `activations` Map
// (which persists across `it` blocks — there is no test hook to clear it,
// only per-tick reconciliation against the current findMany result) never
// carries state between unrelated cases.
let nextId = 0;
function source(overrides: Partial<{
  id: string;
  kind: string;
  url: string | null;
  pollSeconds: number;
  lastPolledAt: Date | null;
  lastModified: string | null;
  tournamentId: string;
}> = {}) {
  nextId += 1;
  return {
    id: `src-${nextId}`,
    kind: "PGN_URL",
    url: "https://venue.example/games.pgn",
    pollSeconds: 5,
    lastPolledAt: null,
    lastModified: null,
    tournamentId: "t1",
    ...overrides,
  };
}

/** The tick after the interval of every source here has passed. */
const later = async (ms = 6_000) => {
  vi.setSystemTime(Date.now() + ms);
  await tick();
};
afterAll(() => void vi.useRealTimers());

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  stopBroadcastPoller();
  vi.clearAllMocks();
  mockJobRunCreate.mockResolvedValue({ id: "run-1" } as never);
  mockJobRunUpdate.mockResolvedValue({} as never);
  mockUpdate.mockResolvedValue({} as never);
});

describe("tick", () => {
  it("does nothing when there are no ACTIVE PGN_URL sources", async () => {
    mockFindMany.mockResolvedValue([]);
    await tick();
    expect(mockFetchPgn).not.toHaveBeenCalled();
  });

  describe("LiveChess", () => {
    const answer = (pgn: string) => ({ tournaments: [], tournament: null, games: [{ name: "round-1/game-1.pgn", pgn }] });

    it("leaves a LiveChess on the arbiter's own computer to their browser", async () => {
      mockFindMany.mockResolvedValue([source({ kind: "LIVECHESS", url: "http://localhost:1982/liveviewer/index.html" })] as never);
      await tick();
      expect(liveChess.read).not.toHaveBeenCalled();
      expect(mockUpdate).not.toHaveBeenCalled();
    });

    it("reads one in the network over the same connection and ingests only what is new", async () => {
      const s = source({ kind: "LIVECHESS", url: "192.168.1.50:1982" });
      mockFindMany.mockResolvedValue([s] as never);
      liveChess.read.mockResolvedValue(answer("1. e4 *"));
      await tick();
      await later();
      expect(liveChess.opened).toHaveBeenCalledTimes(1);
      expect(mockIngest).toHaveBeenCalledTimes(1);
      liveChess.read.mockResolvedValue(answer("1. e4 e5 *"));
      await later();
      expect(mockIngest).toHaveBeenCalledTimes(2);

      mockFindMany.mockResolvedValue([]);
      await tick();
      expect(liveChess.close).toHaveBeenCalledTimes(1);
    });

    it("keeps the source active when LiveChess does not answer", async () => {
      const s = source({ kind: "LIVECHESS", url: "192.168.1.51:1982" });
      mockFindMany.mockResolvedValue([s] as never);
      liveChess.read.mockRejectedValue(new Error("LiveChess not reachable"));
      await tick();
      const data = mockUpdate.mock.calls.at(-1)![0].data;
      expect(data.lastError).toContain("LiveChess not reachable");
      expect(data.status).toBeUndefined();
    });
  });

  it("skips a source that is not due yet", async () => {
    const s = source({ pollSeconds: 3600, lastPolledAt: new Date() });
    mockFindMany.mockResolvedValue([s] as never);
    await tick();
    expect(mockFetchPgn).not.toHaveBeenCalled();
  });

  it("polls a source that has never been polled (lastPolledAt null) immediately", async () => {
    const s = source({ lastPolledAt: null });
    mockFindMany.mockResolvedValue([s] as never);
    mockFetchPgn.mockResolvedValue({ status: "not-modified" });
    await tick();
    expect(mockFetchPgn).toHaveBeenCalledWith(s.url, { ifModifiedSince: null });
  });

  it("polls a source once its poll interval has elapsed", async () => {
    const s = source({ pollSeconds: 5, lastPolledAt: new Date(Date.now() - 6_000) });
    mockFindMany.mockResolvedValue([s] as never);
    mockFetchPgn.mockResolvedValue({ status: "not-modified" });
    await tick();
    expect(mockFetchPgn).toHaveBeenCalledTimes(1);
  });

  it("a fresh (ok) fetch result is ingested and lastModified is updated when it changed", async () => {
    const s = source({ lastModified: "old-etag" });
    mockFindMany.mockResolvedValue([s] as never);
    mockFetchPgn.mockResolvedValue({ status: "ok", text: "[Event \"X\"]\n\n1. e4 *", lastModified: "new-etag" });
    mockIngest.mockResolvedValue({} as never);
    await tick();
    expect(mockIngest).toHaveBeenCalledWith(s.id, "[Event \"X\"]\n\n1. e4 *", expect.objectContaining({ log: expect.any(Function) }));
    expect(mockUpdate).toHaveBeenCalledWith({ where: { id: s.id }, data: { lastModified: "new-etag" } });
  });

  it("does not re-write lastModified when the fetch returns the same value", async () => {
    const s = source({ lastModified: "same-etag" });
    mockFindMany.mockResolvedValue([s] as never);
    mockFetchPgn.mockResolvedValue({ status: "ok", text: "pgn", lastModified: "same-etag" });
    mockIngest.mockResolvedValue({} as never);
    await tick();
    const lastModifiedWrites = mockUpdate.mock.calls.filter((c) => "lastModified" in (c[0] as { data: object }).data);
    expect(lastModifiedWrites).toHaveLength(0);
  });

  it("a 304 not-modified response clears lastError and never calls ingestPgnText", async () => {
    const s = source();
    mockFindMany.mockResolvedValue([s] as never);
    mockFetchPgn.mockResolvedValue({ status: "not-modified" });
    await tick();
    expect(mockIngest).not.toHaveBeenCalled();
    expect(sourceSeen).toHaveBeenCalledWith(expect.objectContaining({ id: s.id }));
  });

  it("a source with no URL fails fast with INVALID_URL and is marked ERROR without ever calling fetchPgn", async () => {
    const s = source({ url: null });
    mockFindMany.mockResolvedValue([s] as never);
    await tick();
    expect(mockFetchPgn).not.toHaveBeenCalled();
    expect(mockUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: s.id },
        data: expect.objectContaining({ status: "ERROR", lastError: expect.stringContaining("no URL") }),
      }),
    );
  });

  it("a transient NETWORK fetch failure keeps polling (no status flip) and only records lastError", async () => {
    const s = source();
    mockFindMany.mockResolvedValue([s] as never);
    mockFetchPgn.mockRejectedValue(new BroadcastFetchError("NETWORK", "ECONNRESET"));
    await tick();
    const call = mockUpdate.mock.calls.find((c) => (c[0] as { where: { id: string } }).where.id === s.id);
    expect(call).toBeTruthy();
    const data = call![0] as { data: Record<string, unknown> };
    expect(data.data.lastError).toContain("ECONNRESET");
    expect(data.data.status).toBeUndefined();
  });

  it("a non-transient BLOCKED_URL fetch failure marks the source ERROR", async () => {
    const s = source();
    mockFindMany.mockResolvedValue([s] as never);
    mockFetchPgn.mockRejectedValue(new BroadcastFetchError("BLOCKED_URL", "host not allowed"));
    await tick();
    const call = mockUpdate.mock.calls.find((c) => (c[0] as { where: { id: string } }).where.id === s.id);
    expect((call![0] as { data: Record<string, unknown> }).data.status).toBe("ERROR");
  });

  it("malformed/unexpected payload: ingestPgnText throwing is caught, logged, and does not crash the tick", async () => {
    const s = source();
    mockFindMany.mockResolvedValue([s] as never);
    mockFetchPgn.mockResolvedValue({ status: "ok", text: "not a pgn at all", lastModified: null });
    mockIngest.mockRejectedValue(new Error("malformed PGN: unexpected token"));
    await expect(tick()).resolves.toBeUndefined();
    const call = mockUpdate.mock.calls.find((c) => (c[0] as { where: { id: string } }).where.id === s.id);
    expect((call![0] as { data: Record<string, unknown> }).data.lastError).toContain("malformed PGN");
  });

  it("re-uses the same JobRun activation across repeated due polls of the same source", async () => {
    const s = source({ pollSeconds: 5, lastPolledAt: null });
    mockFindMany.mockResolvedValue([s] as never);
    mockFetchPgn.mockResolvedValue({ status: "not-modified" });
    await tick();
    await later();
    expect(mockFetchPgn).toHaveBeenCalledTimes(2);
    expect(mockJobRunCreate).toHaveBeenCalledTimes(1);
  });

  it("finalizes the activation (JobRun SUCCESS) once a previously-active source disappears", async () => {
    const s = source({ pollSeconds: 5, lastPolledAt: null });
    mockFindMany.mockResolvedValueOnce([s] as never);
    mockFetchPgn.mockResolvedValue({ status: "not-modified" });
    await tick(); // activates: creates run-1

    mockFindMany.mockResolvedValueOnce([]);
    await tick(); // source vanished -> finalize

    expect(mockJobRunUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "run-1" },
        data: expect.objectContaining({ status: "SUCCESS", finishedAt: expect.any(Date) }),
      }),
    );
  });

  // RISK-034: a generic (non-BroadcastFetchError) exception from ingestPgnText
  // — e.g. a transient DB blip or a one-off malformed PGN snapshot read
  // mid-write by the venue feed — is NOT treated as `transient` by the
  // `err instanceof BroadcastFetchError` check in pollSource's catch block,
  // so it permanently flips the source to ERROR. The file header/CLAUDE.md
  // frame fetch failures as "often transient (venue Wi-Fi) — keep polling",
  // but this path silently disables all future polling for the source until
  // an arbiter manually notices lastError and reactivates it — a real risk
  // of losing broadcast updates for the rest of a live round on a single
  // transient ingest hiccup. Whether this ERROR-and-halt is deliberate
  // (surface real ingest bugs loudly) or an oversight (should retry like a
  // fetch NETWORK error) needs a human call — flagging rather than fixing
  // since it changes what arbiters observe on a live broadcast source.
  it.fails(
    "a transient (non-fetch) ingest exception should not permanently disable the source (RISK-034)",
    async () => {
      const s = source();
      mockFindMany.mockResolvedValue([s] as never);
      mockFetchPgn.mockResolvedValue({ status: "ok", text: "pgn", lastModified: null });
      mockIngest.mockRejectedValue(new Error("ECONNRESET mid-transaction"));
      await tick();
      const call = mockUpdate.mock.calls.find(
        (c) => (c[0] as { where: { id: string } }).where.id === s.id,
      );
      expect((call![0] as { data: Record<string, unknown> }).data.status).toBeUndefined();
    },
  );

  it("a concurrent tick() call while one is in flight is a no-op (re-entrancy guard)", async () => {
    let releaseFindMany!: (v: unknown[]) => void;
    mockFindMany.mockImplementationOnce(
      () =>
        new Promise<unknown[]>((resolve) => {
          releaseFindMany = resolve;
        }) as never,
    );
    const first = tick();
    const second = tick();
    await second; // must resolve immediately without a second findMany call
    expect(mockFindMany).toHaveBeenCalledTimes(1);
    releaseFindMany([]);
    await first;
    expect(mockFindMany).toHaveBeenCalledTimes(1);
  });

  it("asks twice a second at the shortest interval, never while the last question is open", async () => {
    mockFindMany.mockResolvedValue([source({ pollSeconds: 0.5 })] as never);
    let answer!: () => void;
    mockFetchPgn.mockImplementationOnce(() => new Promise((resolve) => (answer = () => resolve({ status: "not-modified" }))));
    const first = tick();
    await vi.waitFor(() => expect(mockFetchPgn).toHaveBeenCalledTimes(1));
    await later(5_000);
    expect(mockFetchPgn).toHaveBeenCalledTimes(1);
    answer();
    await first;
    mockFetchPgn.mockResolvedValue({ status: "not-modified" });
    await later(500);
    await later(500);
    expect(mockFetchPgn).toHaveBeenCalledTimes(3);
  });

  it("asks less often after failures, and as set again after an answer", async () => {
    mockFindMany.mockResolvedValue([source({ pollSeconds: 0.5 })] as never);
    mockFetchPgn.mockRejectedValue(new BroadcastFetchError("NETWORK", "ECONNRESET"));
    await tick();
    await later(500);
    expect(mockFetchPgn).toHaveBeenCalledTimes(1);
    await later(1_500);
    await later(2_000);
    expect(mockFetchPgn).toHaveBeenCalledTimes(2);
    mockFetchPgn.mockResolvedValue({ status: "not-modified" });
    await later(2_000);
    await later(500);
    expect(mockFetchPgn).toHaveBeenCalledTimes(4);
  });

  it("does not compare the same file twice", async () => {
    mockFindMany.mockResolvedValue([source()] as never);
    mockFetchPgn.mockResolvedValue({ status: "ok", text: "1. e4 *", lastModified: null });
    await tick();
    await later();
    expect(mockIngest).toHaveBeenCalledTimes(1);
  });
});
