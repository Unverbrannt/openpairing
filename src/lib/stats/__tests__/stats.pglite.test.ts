/** Who sees statistics and games, and that corrections count, on a real database. */
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";

const dataDir = mkdtempSync(path.join(os.tmpdir(), "op-stats-"));
vi.stubEnv("OPENPAIRING_PROFILE", "offline");
vi.stubEnv("OPENPAIRING_DATA_DIR", dataDir);
let userId: string | null = null;
vi.mock("@/lib/auth", () => ({ auth: async () => (userId ? { user: { id: userId, role: "ARBITER" } } : null) }));

const { db } = await import("@/lib/db");
const { profileView } = await import("@/lib/profile/audience");
const { loadPlayerStats, loadHeadToHead, loadYearReview } = await import("../player-load");
const { loadTournamentStats } = await import("../tournament-load");
const { ensureImplicitStage } = await import("@/lib/stages/ensure-stage");
const statistics = await import("@/app/api/public/players/[slugOrId]/statistics/route");
const pgn = await import("@/app/api/public/players/[slugOrId]/games.pgn/route");

const KEY = "fide-12345";
let anna: string, other: string, tournamentId: string;
const pairings: string[] = [];
const PGN = `[White "x"]\n[Black "y"]\n[Result "1-0"]\n\n1. e4 c6 2. d4 d5 3. Nc3 dxe4 4. Nxe4 Nd7 5. Qe2 Ngf6 6. Nd6# 1-0\n`;

beforeAll(async () => {
  [anna, other] = await Promise.all(["anna", "other"].map(async (n) => (await db.user.create({ data: { email: `${n}@example.org`, name: n } })).id));
  const t = await db.tournament.create({ data: { name: "Open 2026", publicSlug: "open", type: "ROUND_ROBIN", rounds: 5, visibility: "PUBLISHED", status: "COMPLETED", profileVisibilityDefault: true, dateFrom: new Date("2026-05-01"), createdById: other } });
  tournamentId = t.id;
  const ids: string[] = [];
  for (const [i, name] of ["Anna", "Ben", "Carl", "Dora", "Emil", "Fritz"].entries()) ids.push((await db.player.create({ data: { tournamentId: t.id, name, startingRank: i + 1, ratingInternational: 1500 + 50 * i, ...(i < 2 ? { fideId: i ? "54321" : "12345" } : {}) } })).id);
  for (let r = 1; r <= 5; r++) {
    const round = await db.round.create({ data: { tournamentId: t.id, roundNumber: r, status: "COMPLETED" } });
    pairings.push((await db.pairing.create({ data: { roundId: round.id, boardNumber: 1, whitePlayerId: ids[0], blackPlayerId: ids[r], result: r === 5 ? "BLACK_WIN" : "WHITE_WIN" } })).id);
    if (r === 1) {
      const source = await db.broadcastSource.create({ data: { kind: "PGN_UPLOAD", tournamentId: t.id } });
      await db.broadcastGame.create({ data: { sourceId: source.id, roundId: round.id, pairingId: pairings[0], status: "FINISHED", moveCount: 11, currentFen: "", resultTag: "1-0", pgn: PGN } });
      await db.pairing.create({ data: { roundId: round.id, boardNumber: 2, whitePlayerId: ids[2], blackPlayerId: ids[3], result: "WHITE_WIN_FORFEIT" } });
    }
  }
  await ensureImplicitStage(await db.tournament.findUniqueOrThrow({ where: { id: t.id } }));
  await db.playerProfile.create({ data: { profileKey: KEY, consent: "OPT_IN", claimedByUserId: anna, claimedAt: new Date() } });
}, 120_000);
afterAll(async () => {
  await db.$disconnect();
  rmSync(dataDir, { recursive: true, force: true });
  vi.unstubAllEnvs();
});

const params = { params: Promise.resolve({ slugOrId: KEY }) };
const codes = async () => [(await statistics.GET(new Request("http://localhost/x"), params)).status, (await pgn.GET(new Request("http://localhost/x"), params)).status];
const set = (data: object) => db.playerProfile.update({ where: { profileKey: KEY }, data });

test("public, only the player, nobody: also for direct calls", async () => {
  expect(await codes()).toEqual([200, 200]);
  await set({ statsAudience: "OWNER", gamesAudience: "OWNER" });
  expect(await codes()).toEqual([404, 404]);
  userId = other;
  expect(await codes()).toEqual([404, 404]);
  userId = anna;
  expect(await codes()).toEqual([200, 200]);
  await set({ statsAudience: "OFF", gamesAudience: "OFF" });
  expect(await codes()).toEqual([404, 404]);
  userId = null;
  await set({ statsAudience: "PUBLIC", gamesAudience: "OFF" });
  // No way into the hidden games.
  expect((await loadPlayerStats(KEY, await profileView(KEY)))!.games.every((g) => g.replay === null)).toBe(true);
  await set({ gamesAudience: "PUBLIC" });
});

test("the nemesis is the player's own unless shown", async () => {
  expect((await profileView(KEY)).nemesis).toBe(false);
  await set({ nemesisPublic: true });
  expect((await profileView(KEY)).nemesis).toBe(true);
  await set({ nemesisPublic: false });
});

test("a corrected result changes the statistics of player and tournament", async () => {
  const wins = async () => {
    const t = await loadTournamentStats(tournamentId, undefined, true);
    const p = (await loadPlayerStats(KEY, await profileView(KEY)))!;
    // The forfeit counts nowhere.
    expect([t.total, p.total]).toEqual([5, 5]);
    return [t.stats.find((s) => s.key === "colours")!.lines[0].value, p.achievements.map((a) => a.key)];
  };
  expect(await wins()).toEqual([{ kind: "score", wins: 4, draws: 0, losses: 1 }, ["firstTournamentWin", "giantSlayer"]]);
  await db.pairing.update({ where: { id: pairings[4] }, data: { result: "WHITE_WIN" } });
  await new Promise((r) => setTimeout(r, 1_100)); // the version is read once a second
  expect(await wins()).toEqual([{ kind: "score", wins: 5, draws: 0, losses: 0 }, ["firstTournamentWin", "giantSlayer", "fiveInARow", "unbeatenTournament"]]);
});

test("head to head and the year", async () => {
  const view = await profileView(KEY);
  const ben = { key: "fide-54321", view: await profileView("fide-54321") };
  expect(await loadHeadToHead({ key: KEY, view }, ben)).toMatchObject({ wins: 1, draws: 0, losses: 0, tournaments: [{ name: "Open 2026" }] });
  expect(await loadHeadToHead({ key: KEY, view: { ...view, stats: false } }, ben)).toBeNull();
  expect(await loadYearReview(KEY, view, { pkz: null, fideId: null })).toMatchObject({ years: [2026], review: { games: 5, wins: 5, best: { tournament: "Open 2026" } } });
  expect(await loadYearReview(KEY, { ...view, settings: { ...view.settings, yearReviewShown: false } }, { pkz: null, fideId: null })).toBeNull();
});
