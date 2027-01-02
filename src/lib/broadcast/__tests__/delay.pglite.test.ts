/**
 * The broadcast delay from end to end on PGlite
 * (docs/plans/broadcast-delay-results-projector.md): with 15 minutes no public
 * answer holds a newer move, while the projector has it at once; recognised
 * results, and results entered and taken back.
 */
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";

const dataDir = mkdtempSync(path.join(os.tmpdir(), "op-delay-"));
vi.stubEnv("OPENPAIRING_PROFILE", "offline");
vi.stubEnv("OPENPAIRING_DATA_DIR", dataDir);

const actor = vi.hoisted(() => ({ session: null as null | { user: { id: string; role: string; email: string; name: string } } }));
vi.mock("@/lib/auth", () => ({ auth: vi.fn(async () => actor.session) }));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined, getAll: () => [] }), headers: async () => new Headers() }));
vi.mock("next-intl/server", () => ({
  getTranslations: async () => Object.assign((key: string) => key, { has: () => true, rich: (key: string) => key }),
  getLocale: async () => "de",
}));

const { db } = await import("@/lib/db");
const { ingestPgnText } = await import("../ingest");
const { ensureImplicitStage } = await import("@/lib/stages/ensure-stage");
const routes = {
  broadcast: (await import("@/app/api/public/tournaments/[slugOrId]/broadcast/snapshot/route")).GET,
  games: (await import("@/app/api/public/tournaments/[slugOrId]/snapshot/games/route")).GET,
  pairings: (await import("@/app/api/public/tournaments/[slugOrId]/snapshot/pairings/route")).GET,
  pairingsJson: (await import("@/app/api/public/tournaments/[slugOrId]/pairings.json/route")).GET,
  pgn: (await import("@/app/api/public/tournaments/[slugOrId]/games.pgn/route")).GET,
} as const;
const projector = (await import("@/app/api/projector/[id]/games/route")).GET;
const projectorPairings = (await import("@/app/api/projector/[id]/pairings/route")).GET;
const projectorSettings = (await import("@/app/api/projector/[id]/settings/route")).PUT;
const projectorLink = (await import("@/app/api/tournaments/[id]/projector-link/route")).POST;
const settingsRoute = (await import("@/app/api/tournaments/[id]/broadcast/settings/route")).PATCH;
const gamesRoute = (await import("@/app/api/tournaments/[id]/broadcast/games/route")).GET;
const { markInterrupted, sourceSeen } = await import("../seen");
const roundRoute = (await import("@/app/api/tournaments/[id]/rounds/[roundNumber]/route")).PATCH;
const playersRoute = (await import("@/app/api/tournaments/[id]/export/livechess-players/route")).GET;

const START = Date.parse("2027-01-02T14:00:00Z");
const at = (minutes: number) => vi.setSystemTime(START + minutes * 60_000);

type Handler = (request: Request, context: { params: Promise<never> }) => Promise<Response>;
const call = async (handler: unknown, params: Record<string, string>, query = "", body?: unknown, method = "GET") =>
  (handler as Handler)(new Request(`http://localhost/x${query}`, { method, headers: { "content-type": "application/json" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) }), { params: Promise.resolve(params) as Promise<never> });

let owner: { user: { id: string; role: string; email: string; name: string } };
beforeAll(async () => {
  const user = await db.user.create({ data: { email: "o@example.org", name: "O", role: "ARBITER", passwordHash: "x" } });
  owner = { user: { id: user.id, role: "ARBITER", email: "o@example.org", name: "O" } };
  vi.useFakeTimers({ toFake: ["Date"] });
});
afterAll(async () => {
  vi.useRealTimers();
  await db.$disconnect();
  rmSync(dataDir, { recursive: true, force: true });
  vi.unstubAllEnvs();
});
beforeEach(() => {
  actor.session = null;
  at(0);
});

/** A published Swiss with round 1 under way on two boards, broadcast with the given delay. */
async function tournament(data: object = {}) {
  const slug = `t-${Math.random().toString(36).slice(2)}`;
  const t = await db.tournament.create({ data: { name: "Open", publicSlug: slug, visibility: "PUBLISHED", type: "SWISS", status: "IN_PROGRESS", rounds: 3, createdById: owner.user.id, projectorKey: `key-${slug}`, broadcastDelayMinutes: 15, ...data } });
  await ensureImplicitStage(t);
  const names = ["Anna", "Bernd", "Clara", "Dirk"];
  const players = [];
  for (const [i, name] of names.entries()) players.push(await db.player.create({ data: { name, tournamentId: t.id, startingRank: i + 1, ratingNational: 2000 - i } }));
  const stage = await db.stage.findFirstOrThrow({ where: { tournamentId: t.id } });
  const round = await db.round.create({ data: { tournamentId: t.id, roundNumber: 1, status: "PAIRED", stageId: stage.id } });
  const pairings = [];
  for (const b of [0, 1]) pairings.push(await db.pairing.create({ data: { roundId: round.id, boardNumber: b + 1, whitePlayerId: players[2 * b].id, blackPlayerId: players[2 * b + 1].id } }));
  const source = await db.broadcastSource.create({ data: { tournamentId: t.id, kind: "PGN_UPLOAD" } });
  const play = async (moves: string, result = "*") =>
    ingestPgnText(source.id, `[Event "Open"]\n[Round "1"]\n[Board "1"]\n[White "Anna"]\n[Black "Bernd"]\n[Result "${result}"]\n\n${moves} ${result}\n`);
  return { id: t.id, slug, key: `key-${slug}`, pairings, play };
}
type T = Awaited<ReturnType<typeof tournament>>;

/** Everything a visitor can fetch, as one text. */
async function publicAnswers(t: T): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  for (const [name, handler] of Object.entries(routes)) {
    for (const query of name === "broadcast" ? ["", "?rev=0", "?rev=999"] : [""]) {
      const answer = await call(handler, { slugOrId: t.slug }, query);
      // A refusal would prove nothing.
      expect(answer.status, name).toBe(200);
      // Ids are random: one may hold the letters of a move.
      out[name + query] = (await answer.text()).replace(/\bc[a-z0-9]{24}\b/g, "id");
    }
  }
  return out;
}
const shown = async (t: T) => JSON.parse((await publicAnswers(t)).broadcast).games[0];
const onProjector = async (t: T) => (await (await call(projector, { id: t.id }, `?round=1&key=${t.key}`)).json()).games[0];
const enter = async (t: T, result: string) => {
  actor.session = owner;
  const r = await call(roundRoute, { id: t.id, roundNumber: "1" }, "", { results: [{ pairingId: t.pairings[0].id, result }] }, "PATCH");
  actor.session = null;
  expect(r.status).toBe(200);
};
const result = async (t: T) => (await db.pairing.findUniqueOrThrow({ where: { id: t.pairings[0].id } })).result;

describe("15 minutes of delay", () => {
  it("no public answer holds a newer move; the projector has it at once", async () => {
    const t = await tournament();
    await t.play("1. e4");
    at(10);
    await t.play("1. e4 c5 2. Nf3");
    at(12);
    await t.play("1. e4 c5 2. Nf3 Nc6 3. Bb5");

    // Nothing is 15 minutes old: not even that the game runs.
    at(14);
    for (const [name, text] of Object.entries(await publicAnswers(t))) expect(text, name).not.toMatch(/e4|4P3|LIVE/);
    expect(await onProjector(t)).toMatchObject({ moveCount: 5, status: "LIVE", lastMove: { text: "3. Bb5", squares: ["f1", "b5"] } });

    // The state of 15 minutes ago, minute by minute.
    for (const [minute, moves] of [[15, 1], [24, 1], [25, 3], [26, 3], [27, 5]] as const) {
      at(minute);
      const answers = await publicAnswers(t);
      expect(JSON.parse(answers.broadcast).games[0].moveCount, `minute ${minute}`).toBe(moves);
      for (const [name, text] of Object.entries(answers)) {
        if (moves < 5) expect(text, `${name} at minute ${minute}`).not.toMatch(/Bb5|1B2/);
        if (moves < 3) expect(text, `${name} at minute ${minute}`).not.toMatch(/Nf3|5N2/);
      }
      if (moves === 1) expect(answers.pgn).toContain("e4");
    }
  });

  it("result and end appear to the public after the delay too, whoever entered it", async () => {
    const t = await tournament();
    await t.play("1. e4");
    at(20);
    await t.play("1. e4 e5", "1-0");
    await enter(t, "WHITE_WIN");
    expect(await onProjector(t)).toMatchObject({ status: "FINISHED", result: "1-0", endedAt: new Date(START + 20 * 60_000).toISOString() });
    at(34);
    for (const [name, text] of Object.entries(await publicAnswers(t))) expect(text, name).not.toMatch(/WHITE_WIN|"1-0"|FINISHED/);
    expect(await shown(t)).toMatchObject({ status: "LIVE", resultTag: null });
    at(35);
    expect(await shown(t)).toMatchObject({ status: "FINISHED" });
    expect((await publicAnswers(t)).pairings).toContain("WHITE_WIN");
  });

  it("who runs the tournament sees it at once, unless that is turned off", async () => {
    const t = await tournament();
    await t.play("1. e4");
    actor.session = owner;
    expect(JSON.parse((await publicAnswers(t)).broadcast)).toMatchObject({ undelayed: true, delayMinutes: 15, games: [{ moveCount: 1 }] });
    await call(settingsRoute, { id: t.id }, "", { broadcastStaffLive: false }, "PATCH");
    expect(JSON.parse((await publicAnswers(t)).broadcast)).toMatchObject({ undelayed: false, games: [] });
  });

  it("without a delay everybody sees the move at once", async () => {
    const t = await tournament({ broadcastDelayMinutes: 0 });
    await t.play("1. e4");
    expect(await shown(t)).toMatchObject({ moveCount: 1, status: "LIVE" });
  });
});

describe("the projector's secret link", () => {
  it("opens with the key only, and the old key ends with a new one", async () => {
    const t = await tournament();
    await t.play("1. e4");
    const status = async (query: string) => [(await call(projector, { id: t.id }, `?round=1${query}`)).status, (await call(projectorPairings, { id: t.id }, `?${query.slice(1)}`)).status];
    expect(await status("")).toEqual([401, 401]);
    expect(await status("&key=wrong")).toEqual([401, 401]);
    expect(await status(`&key=${t.key}`)).toEqual([200, 200]);
    expect((await call(projectorLink, { id: t.id }, "", undefined, "POST")).status).toBe(401);
    actor.session = owner;
    const { projectorKey } = await (await call(projectorLink, { id: t.id }, "", undefined, "POST")).json();
    actor.session = null;
    expect(await status(`&key=${t.key}`)).toEqual([401, 401]);
    expect(await status(`&key=${projectorKey}`)).toEqual([200, 200]);
  });

  it("the live boards' settings reach every projector with the next answer", async () => {
    const t = await tournament();
    const live = { slots: 2, seconds: 20, fixed: ["1"], lingerMinutes: 3 };
    expect((await call(projectorSettings, { id: t.id }, "", live, "PUT")).status).toBe(401);
    expect((await call(projectorSettings, { id: t.id }, `?key=${t.key}`, live, "PUT")).status).toBe(200);
    expect((await (await call(projector, { id: t.id }, `?round=1&key=${t.key}`)).json()).live).toEqual(live);
  });

  it("the key is in no public answer", async () => {
    const t = await tournament();
    for (const [name, text] of Object.entries(await publicAnswers(t))) expect(text, name).not.toContain(t.key);
  });
});

describe("recognised results", () => {
  it("are only suggested where that is set", async () => {
    const t = await tournament({ broadcastAutoResults: false });
    await t.play("1. f3 e5 2. g4 Qh4#");
    expect(await result(t)).toBe("NOT_PLAYED");
    expect(await onProjector(t)).toMatchObject({ status: "FINISHED", result: "0-1" });
  });

  it("are entered by themselves in a new tournament, marked until the arbiter changes them", async () => {
    const t = await tournament();
    await t.play("1. f3 e5 2. g4 Qh4#");
    expect(await result(t)).toBe("BLACK_WIN");
    const auto = async () => (await db.broadcastGame.findFirstOrThrow({ where: { pairingId: t.pairings[0].id } })).autoEnteredAt;
    expect(await auto()).not.toBeNull();
    // The public learns of it with the delay only, and no next round is paired.
    expect((await publicAnswers(t)).pairingsJson).not.toContain("BLACK_WIN");
    expect(await db.round.count({ where: { tournamentId: t.id, status: { not: "PENDING" } } })).toBe(1);
    await enter(t, "WHITE_WIN");
    await onProjector(t);
    expect(await auto()).toBeNull();
    await t.play("1. f3 e5 2. g4 Qh4#");
    expect(await result(t)).toBe("WHITE_WIN");
  });

  it("are entered by themselves where that is set, also the ones already there", async () => {
    const t = await tournament({ broadcastAutoResults: false });
    await t.play("1. f3 e5 2. g4 Qh4#");
    actor.session = owner;
    expect((await call(settingsRoute, { id: t.id }, "", { broadcastAutoResults: true }, "PATCH")).status).toBe(200);
    expect(await result(t)).toBe("BLACK_WIN");
  });

  it("never replace a result entered by hand", async () => {
    const t = await tournament({ broadcastAutoResults: true });
    await t.play("1. e4");
    await enter(t, "DRAW");
    await t.play("1. e4 e5", "1-0");
    expect(await result(t)).toBe("DRAW");
    expect(await onProjector(t)).toMatchObject({ status: "FINISHED", result: "1/2-1/2" });
  });

  it("a result entered ends the game, one taken back makes it live again and is not entered anew", async () => {
    const t = await tournament({ broadcastAutoResults: true });
    await t.play("1. e4");
    await enter(t, "DRAW");
    expect(await onProjector(t)).toMatchObject({ status: "FINISHED" });
    await enter(t, "NOT_PLAYED");
    expect(await onProjector(t)).toMatchObject({ status: "LIVE", endedAt: null, result: null });
    await t.play("1. e4 e5", "1-0");
    expect(await result(t)).toBe("WHITE_WIN");
    await enter(t, "NOT_PLAYED");
    await t.play("1. e4 e5", "1-0");
    expect(await result(t)).toBe("NOT_PLAYED");
    expect(await onProjector(t)).toMatchObject({ status: "LIVE" });
  });

  it("a long silence ends nothing", async () => {
    const t = await tournament({ broadcastAutoResults: true });
    await t.play("1. e4");
    at(600);
    expect(await onProjector(t)).toMatchObject({ status: "LIVE" });
    expect(await result(t)).toBe("NOT_PLAYED");
  });
});

it("shows the public the boards played on only: 3 of the 10 reported", async () => {
  const t = await tournament({ broadcastDelayMinutes: 0 });
  const round = await db.round.findFirstOrThrow({ where: { tournamentId: t.id } });
  for (let b = 3; b <= 9; b++) {
    const [w, l] = await Promise.all([`W${b}`, `B${b}`].map((name, i) => db.player.create({ data: { name, tournamentId: t.id, startingRank: 2 * b + i } })));
    await db.pairing.create({ data: { roundId: round.id, boardNumber: b, whitePlayerId: w.id, blackPlayerId: l.id } });
  }
  const source = await db.broadcastSource.create({ data: { tournamentId: t.id, kind: "LIVECHESS", status: "ACTIVE", url: "http://localhost:1982" } });
  const names = [["Anna", "Bernd"], ["Clara", "Dirk"], ...[3, 4, 5, 6, 7, 8, 9].map((b) => [`W${b}`, `B${b}`]), ["Niemand", "Keiner"]];
  // Boards 1–3 play, 4–6 wait, 7–9 still hold an old position, 10 has no pairing.
  const pgn = names.map(([w, l], i) => `[Round "1"]\n[Board "${i + 1}"]\n[White "${w}"]\n[Black "${l}"]\n[Result "*"]\n${i >= 6 && i < 9 ? '[OpenPairingBoard "OFF"]\n' : ""}\n${i >= 3 && i < 6 ? "" : "1. e4 "}*\n`).join("\n");
  await ingestPgnText(source.id, pgn);
  const answers = await publicAnswers(t);
  expect(JSON.parse(answers.broadcast).games.map((g: { board: number }) => g.board)).toEqual([1, 2, 3]);
  expect(JSON.parse(answers.games).games).toHaveLength(3);
  expect((await (await call(projector, { id: t.id }, `?round=1&key=${t.key}`)).json()).games).toHaveLength(3);
  actor.session = owner;
  const all = (await (await call(gamesRoute, { id: t.id })).json()) as { phase: string }[];
  expect(all.map((g) => g.phase).sort()).toEqual(["live", "live", "live", "off", "off", "off", "unmatched", "waiting", "waiting", "waiting"]);
});

it("keeps the last position when the source falls silent, and says so", async () => {
  const t = await tournament({ broadcastDelayMinutes: 0 });
  await t.play("1. e4");
  const source = await db.broadcastSource.findFirstOrThrow({ where: { tournamentId: t.id } });
  await db.broadcastSource.update({ where: { id: source.id }, data: { kind: "LIVECHESS", status: "ACTIVE", pollSeconds: 0.5, lastSeenAt: new Date() } });
  const revision = async () => (await db.tournament.findUniqueOrThrow({ where: { id: t.id } })).broadcastRevision;
  const before = await revision();
  await markInterrupted(new Date(Date.now() + 19_000));
  expect((await shown(t)).phase).toBe("live");
  await markInterrupted(new Date(Date.now() + 21_000));
  expect(await shown(t)).toMatchObject({ phase: "interrupted", moveCount: 1, status: "LIVE" });
  expect(await revision()).toBe(before + 1);
  await sourceSeen({ id: source.id, tournamentId: t.id });
  expect((await shown(t)).phase).toBe("live");
  expect(await revision()).toBe(before + 2);
});

it("the player list for LiveChess holds every player and changes nothing", async () => {
  const t = await tournament();
  const everything = async () => JSON.stringify([await db.tournament.findUnique({ where: { id: t.id } }), await db.player.findMany({ where: { tournamentId: t.id } }), await db.round.findMany({ where: { tournamentId: t.id }, include: { pairings: true } })]);
  const before = await everything();
  expect((await call(playersRoute, { id: t.id })).status).toBe(401);
  actor.session = owner;
  const r = await call(playersRoute, { id: t.id });
  expect(r.headers.get("content-disposition")).toContain("Spielerliste");
  const text = await r.text();
  for (const name of ["Anna", "Bernd", "Clara", "Dirk"]) expect(text).toContain(`"${name}"`);
  expect(text).toMatch(/White "Anna"\]\s+\[Black "Bernd"/);
  expect(await everything()).toBe(before);
});
