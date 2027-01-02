import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  resolve: vi.fn(),
  portalEmail: vi.fn(),
  contact: vi.fn(),
  mayManage: vi.fn(),
  mayTry: vi.fn(),
  lockRound: vi.fn(),
  player: vi.fn(),
  registration: vi.fn(),
  registrationUpdate: vi.fn(),
  rounds: vi.fn(),
  schedule: vi.fn(),
  byes: vi.fn(),
  upsert: vi.fn(),
  deleteMany: vi.fn(),
}));

vi.mock("@/lib/db", () => {
  const db = {
    player: { findFirst: m.player },
    registration: { findFirst: m.registration, findUniqueOrThrow: m.registration, update: m.registrationUpdate },
    round: { findMany: m.rounds, upsert: async (a: { create: { roundNumber: number } }) => ({ id: `r${a.create.roundNumber}` }) },
    roundSchedule: { findMany: m.schedule },
    excludedRound: { findMany: m.byes, upsert: m.upsert, deleteMany: m.deleteMany },
  };
  return { db: { ...db, $transaction: (run: (tx: unknown) => unknown): unknown => run(db) } };
});
vi.mock("@/lib/public/resolve-public-tournament", () => ({ resolvePublicTournamentForApi: m.resolve }));
vi.mock("@/lib/portal-auth", () => ({ getPortalEmail: m.portalEmail }));
vi.mock("@/lib/registration/contact", () => ({ registrationContact: m.contact }));
vi.mock("@/lib/registration/manage", () => ({ mayManage: m.mayManage }));
vi.mock("@/lib/address-limit", () => ({ addressMayTry: m.mayTry }));
vi.mock("@/lib/rounds/lock", () => ({ lockRound: m.lockRound, lockTournamentRow: vi.fn() }));
vi.mock("next-intl/server", () => ({ getTranslations: vi.fn(async () => (key: string) => key) }));

import { DELETE, GET, POST } from "../route";

/** Rounds 1 to 3 half a point, 4 none, 5 not allowed. */
const RULES = { rounds: [0.5, 0.5, 0.5, 0, null], max: 2, maxScoring: null, approval: false };
const tournament = (over: object = {}) => ({ id: "T", type: "SWISS", status: "SETUP", rounds: 5, byeRequestCutoffHours: 24, pointsForRequestedBye: 0.5, byeRules: JSON.stringify(RULES), ...over });
const bye = (roundNumber: number, requestedBy = "PLAYER", status = "APPROVED") => ({ status, points: null, requestedBy, round: { roundNumber } });

const params = { params: Promise.resolve({ slugOrId: "T" }) };
const url = (q: object) => `http://x/byes?${new URLSearchParams(q as Record<string, string>)}`;
type Answer = { status: number; body: { error?: string; code?: string; rounds?: { round: number; bye: object | null; refusal: string | null }[] } };
const read = async (res: Response): Promise<Answer> => ({ status: res.status, body: await res.json() });
const post = async (body: object) => read(await POST(new Request("http://x/byes", { method: "POST", body: JSON.stringify(body) }), params));
const remove = async (q: object) => read(await DELETE(new Request(url(q), { method: "DELETE" }), params));
const get = async (q: object) => read(await GET(new Request(url(q)), params));

beforeEach(() => {
  vi.resetAllMocks();
  m.resolve.mockResolvedValue(tournament());
  m.portalEmail.mockResolvedValue("player@example.com");
  m.mayTry.mockResolvedValue(true);
  m.lockRound.mockResolvedValue("PENDING");
  m.player.mockResolvedValue({ id: "P" });
  m.rounds.mockResolvedValue([]);
  m.schedule.mockResolvedValue([]);
  m.byes.mockResolvedValue([]);
});

describe("who may", () => {
  it("404 for an unknown tournament, before the cookie is read", async () => {
    m.resolve.mockResolvedValue(null);
    expect((await post({ playerId: "P", roundNumber: 2 })).status).toBe(404);
    expect(m.portalEmail).not.toHaveBeenCalled();
  });

  it.each(["ROUND_ROBIN", "WAM", "KNOCKOUT", "SWISS_TEAM", "RR_TEAM", "KNOCKOUT_TEAM"])("%s offers none", async (type) => {
    m.resolve.mockResolvedValue(tournament({ type }));
    expect(await post({ playerId: "P", roundNumber: 2 })).toMatchObject({ status: 409, body: { error: "byeRequestsNotAvailable" } });
  });

  it("401 without the portal cookie, nothing is looked up", async () => {
    m.portalEmail.mockResolvedValue(null);
    for (const res of [await post({ playerId: "P", roundNumber: 2 }), await remove({ playerId: "P", roundNumber: 2 }), await get({ playerId: "P" })]) expect(res.status).toBe(401);
    expect(m.player).not.toHaveBeenCalled();
  });

  it("only players of the own address, letter case aside", async () => {
    await post({ playerId: "P", roundNumber: 2 });
    expect(m.player.mock.calls[0][0].where).toMatchObject({ id: "P", tournamentId: "T", email: { equals: "player@example.com", mode: "insensitive" } });
    m.player.mockResolvedValue(null);
    expect((await post({ playerId: "other", roundNumber: 2 })).status).toBe(404);
    expect(m.upsert).toHaveBeenCalledTimes(1);
  });

  it("somebody else's registration: 404", async () => {
    m.registration.mockResolvedValue({ id: "G", status: "PENDING", playerId: null, playerData: {} });
    m.mayManage.mockResolvedValue(false);
    expect((await post({ registrationId: "G", roundNumber: 2 })).status).toBe(404);
    expect(m.registrationUpdate).not.toHaveBeenCalled();
  });

  it("too many attempts: 429; no target: 400; finished: 409", async () => {
    expect((await post({ roundNumber: 2 })).status).toBe(400);
    m.resolve.mockResolvedValue(tournament({ status: "COMPLETED" }));
    expect(await post({ playerId: "P", roundNumber: 2 })).toMatchObject({ status: 409, body: { error: "tournamentFinishedNoByes" } });
    m.mayTry.mockResolvedValue(false);
    expect((await post({ playerId: "P", roundNumber: 2 })).status).toBe(429);
  });
});

describe("sitting out a round", () => {
  it("counts at once, or waits for the arbiter when the rules say so", async () => {
    expect((await post({ playerId: "P", roundNumber: 2 })).status).toBe(201);
    m.resolve.mockResolvedValue(tournament({ byeRules: JSON.stringify({ ...RULES, approval: true }) }));
    await post({ playerId: "P", roundNumber: 2 });
    expect(m.upsert.mock.calls.map(([a]) => a.create.status)).toEqual(["APPROVED", "PENDING"]);
  });

  it.each([
    ["notAllowed", 5, (): unknown => undefined],
    ["paired", 1, (): unknown => m.rounds.mockResolvedValue([{ roundNumber: 1, status: "PAIRED" }])],
    ["deadline", 2, (): unknown => m.schedule.mockResolvedValue([{ roundNumber: 2, dateTime: new Date(Date.now() + 23 * 3_600_000) }])],
    ["max", 3, (): unknown => m.byes.mockResolvedValue([bye(1), bye(2)])],
  ] as const)("refused: %s", async (code, roundNumber, arrange) => {
    arrange();
    expect(await post({ playerId: "P", roundNumber })).toMatchObject({ status: 409, body: { code } });
    expect(m.upsert).not.toHaveBeenCalled();
  });

  it("paired while the page was open: refused under the lock", async () => {
    m.lockRound.mockResolvedValue("PAIRED");
    expect(await post({ playerId: "P", roundNumber: 2 })).toMatchObject({ status: 409, body: { code: "paired" } });
    expect(m.upsert).not.toHaveBeenCalled();
  });

  it("twice: 409; a round the tournament does not have: 404", async () => {
    m.byes.mockResolvedValue([bye(2)]);
    expect(await post({ playerId: "P", roundNumber: 2 })).toMatchObject({ status: 409, body: { error: "byeAlreadyRequested" } });
    expect((await post({ playerId: "P", roundNumber: 6 })).status).toBe(404);
  });

  it("with a registration not yet approved: kept with it, whatever else it holds", async () => {
    m.registration.mockResolvedValue({ id: "G", status: "PENDING", playerId: null, playerData: { name: "X", byeRounds: [1] } });
    m.mayManage.mockResolvedValue(true);
    expect((await post({ registrationId: "G", token: "t", roundNumber: 2 })).status).toBe(201);
    expect(m.registrationUpdate.mock.calls[0][0].data.playerData).toEqual({ name: "X", byeRounds: [1, 2] });
  });
});

describe("taking it back", () => {
  it("the own bye until the deadline", async () => {
    m.byes.mockResolvedValue([bye(2)]);
    expect((await remove({ playerId: "P", roundNumber: 2 })).status).toBe(200);
    expect(m.deleteMany.mock.calls[0][0].where).toEqual({ playerId: "P", roundId: "r2", requestedBy: "PLAYER" });
  });

  it("not the arbiter's, not in a paired round, not after the deadline", async () => {
    m.byes.mockResolvedValue([bye(2, "ADMIN")]);
    expect((await remove({ playerId: "P", roundNumber: 2 })).status).toBe(409);
    m.byes.mockResolvedValue([bye(2)]);
    m.rounds.mockResolvedValue([{ roundNumber: 2, status: "PAIRED" }]);
    expect((await remove({ playerId: "P", roundNumber: 2 })).status).toBe(409);
    m.rounds.mockResolvedValue([]);
    m.schedule.mockResolvedValue([{ roundNumber: 2, dateTime: new Date() }]);
    expect((await remove({ playerId: "P", roundNumber: 2 })).status).toBe(409);
    expect(m.deleteMany).not.toHaveBeenCalled();
  });
});

it("GET shows every round with what it gives and why not", async () => {
  m.byes.mockResolvedValue([bye(2)]);
  const { body } = await get({ playerId: "P" });
  expect(body.rounds!.map((r) => [r.round, r.refusal, r.bye !== null])).toEqual([[1, null, false], [2, null, true], [3, null, false], [4, null, false], [5, "notAllowed", false]]);
});
