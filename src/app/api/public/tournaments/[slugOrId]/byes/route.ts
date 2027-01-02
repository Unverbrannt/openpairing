import { NextResponse } from "next/server";
import { z } from "zod";
import { getTranslations } from "next-intl/server";
import type { Prisma, Tournament } from "@/generated/prisma/client";
import { addressMayTry } from "@/lib/address-limit";
import { exit, readJson, route, validate } from "@/lib/api/route";
import { byeRulesOf, offersByes } from "@/lib/byes/rules";
import { loadByeRounds, loadPlayerByes, playerByeRounds, registrationByes, roundForBye, type PlayerByeRound } from "@/lib/byes/store";
import { db } from "@/lib/db";
import { emailEquals } from "@/lib/email/address";
import { getPortalEmail } from "@/lib/portal-auth";
import { publishHall } from "@/lib/hall/hub";
import { isRunOnSite, RUN_ON_SITE_CODE } from "@/lib/public/run-on-site";
import { resolvePublicTournamentForApi } from "@/lib/public/resolve-public-tournament";
import { registrationContact } from "@/lib/registration/contact";
import { mayManage } from "@/lib/registration/manage";
import { lockRound, lockTournamentRow } from "@/lib/rounds/lock";

/** Whose byes: a player of the proven portal address, or a registration of the account or the personal link. */
const targetSchema = z
  .object({
    playerId: z.string().min(1).optional(),
    registrationId: z.string().min(1).optional(),
    token: z.string().max(200).optional(),
    roundNumber: z.coerce.number().int().min(1).optional(),
  })
  .refine((b) => b.playerId || b.registrationId, { message: "playerId or registrationId required" });

type Params = { slugOrId: string };
type Who = { kind: "player"; playerId: string } | { kind: "registration"; id: string; rounds: number[] };

const PRIVATE = { headers: { "Cache-Control": "private, no-store" } };
const INVALID_REQUEST = { ns: "apiError", key: "invalidRequest" } as const;

/** Portal write surface: a failure answers 400 invalidRequest. */
async function invalidRequest() {
  const t = await getTranslations("apiError");
  return NextResponse.json({ error: t("invalidRequest") }, { status: 400 });
}

async function open(slugOrId: string, target: z.infer<typeof targetSchema>): Promise<{ tournament: Tournament; who: Who }> {
  const t = await getTranslations("apiError");
  const refuse = (key: Parameters<typeof t>[0], status: number): never => exit(NextResponse.json({ error: t(key) }, { status }));
  const tournament = await resolvePublicTournamentForApi(slugOrId, { checkout: true });
  if (!tournament) return refuse("notFound", 404);
  if (!offersByes(tournament)) return refuse("byeRequestsNotAvailable", 409);
  if (target.registrationId) {
    const registration = await db.registration.findFirst({ where: { id: target.registrationId, tournamentId: tournament.id } });
    if (!registration || !(await mayManage(registration, await registrationContact(tournament.id), target.token))) return refuse("notFound", 404);
    if (registration.status === "APPROVED" && registration.playerId) return { tournament, who: { kind: "player", playerId: registration.playerId } };
    if (registration.status !== "PENDING" && registration.status !== "WAITLISTED") return refuse("notFound", 404);
    return { tournament, who: { kind: "registration", id: registration.id, rounds: registrationByes(registration.playerData) } };
  }
  const email = await getPortalEmail(tournament.id);
  if (!email) return refuse("notAuthenticated", 401);
  const player = await db.player.findFirst({ where: { id: target.playerId, tournamentId: tournament.id, email: emailEquals(email) }, select: { id: true } });
  return player ? { tournament, who: { kind: "player", playerId: player.id } } : refuse("playerNotFound", 404);
}

async function roundsOf(tournament: Tournament, who: Who): Promise<PlayerByeRound[]> {
  if (who.kind === "player") return loadPlayerByes(tournament, who.playerId);
  const rules = byeRulesOf(tournament);
  return playerByeRounds(rules, await loadByeRounds(db, tournament), who.rounds.map((round) => ({ round, points: null, status: rules.approval ? "PENDING" : "APPROVED", byPlayer: true })));
}

async function answer(tournament: Tournament, who: Who, status = 200) {
  const { max, maxScoring, approval } = byeRulesOf(tournament);
  return NextResponse.json({ rounds: await roundsOf(tournament, who), max, maxScoring, approval }, { status, ...PRIVATE });
}

/** The visitor changes something: the tournament takes changes, and the round asked for is known. */
async function forChange(request: Request, slugOrId: string, target: z.infer<typeof targetSchema>) {
  const t = await getTranslations("apiError");
  if (!(await addressMayTry(request, "registration"))) exit(NextResponse.json({ error: t("tooManyRequests") }, { status: 429 }));
  const { tournament, who } = await open(slugOrId, target);
  // Run on site with the offline app: the laptop is the one writer.
  if (isRunOnSite(tournament)) exit(NextResponse.json({ error: t("tournamentRunOnSite"), code: RUN_ON_SITE_CODE }, { status: 409 }));
  // The portal stays open after the end (personal reports); the field does not.
  if (tournament.status === "COMPLETED") exit(NextResponse.json({ error: t("tournamentFinishedNoByes") }, { status: 409 }));
  const round = (await roundsOf(tournament, who)).find((r) => r.round === target.roundNumber);
  if (!round) return exit(NextResponse.json({ error: t("roundNotFound") }, { status: 404 }));
  return { tournament, who, round };
}

/** The registration's own list, rewritten under the Tournament row. */
async function saveRegistrationRounds(tournamentId: string, registrationId: string, change: (rounds: number[]) => number[]): Promise<number[]> {
  return db.$transaction(async (tx) => {
    await lockTournamentRow(tx, tournamentId);
    const row = await tx.registration.findUniqueOrThrow({ where: { id: registrationId }, select: { playerData: true } });
    const rounds = change(registrationByes(row.playerData));
    await tx.registration.update({ where: { id: registrationId }, data: { playerData: { ...(row.playerData as object), byeRounds: rounds } as Prisma.InputJsonValue } });
    return rounds;
  });
}

export const GET = route<Params>("GET /api/public/tournaments/[slugOrId]/byes", { ns: "apiError" }, async (request, { slugOrId }) => {
  const target = validate(targetSchema, Object.fromEntries(new URL(request.url).searchParams), { ...INVALID_REQUEST, details: false });
  const { tournament, who } = await open(slugOrId, target);
  return answer(tournament, who);
});

/** Sit out a round, until the deadline or the pairing (docs/plans/profile-broadcast-statistics.md, step 4). */
export const POST = route<Params>("POST /api/public/tournaments/[slugOrId]/byes", { ns: "apiError", onError: invalidRequest }, async (request, { slugOrId }) => {
  const t = await getTranslations("apiError");
  const body = validate(targetSchema, await readJson(request, INVALID_REQUEST), { ...INVALID_REQUEST, details: false });
  const { tournament, who, round } = await forChange(request, slugOrId, body);
  if (round.bye) return NextResponse.json({ error: t("byeAlreadyRequested") }, { status: 409 });
  const tb = await getTranslations("byes");
  if (round.refusal) return NextResponse.json({ error: tb(`refusal.${round.refusal}`), code: round.refusal }, { status: 409 });
  if (who.kind === "registration") {
    who.rounds = await saveRegistrationRounds(tournament.id, who.id, (rounds) => [...new Set([...rounds, round.round])]);
    return answer(tournament, who, 201);
  }
  await db.$transaction(async (tx) => {
    const row = await roundForBye(tx, tournament.id, round.round);
    // Paired while the page was open: too late.
    if ((await lockRound(tx, row.id)) !== "PENDING") exit(NextResponse.json({ error: tb("refusal.paired"), code: "paired" }, { status: 409 }));
    await tx.excludedRound.upsert({
      where: { playerId_roundId: { playerId: who.playerId, roundId: row.id } },
      create: { playerId: who.playerId, roundId: row.id, status: byeRulesOf(tournament).approval ? "PENDING" : "APPROVED", requestedBy: "PLAYER", requestedAt: new Date() },
      update: {},
    });
  });
  publishHall(tournament.id);
  return answer(tournament, who, 201);
});

/** Takes an own bye back, until the deadline. */
export const DELETE = route<Params>("DELETE /api/public/tournaments/[slugOrId]/byes", { ns: "apiError", onError: invalidRequest }, async (request, { slugOrId }) => {
  const target = validate(targetSchema, Object.fromEntries(new URL(request.url).searchParams), { ...INVALID_REQUEST, details: false });
  const { tournament, who, round } = await forChange(request, slugOrId, target);
  const tb = await getTranslations("byes");
  const tooLate = () => NextResponse.json({ error: tb("cancelTooLate") }, { status: 409 });
  if (!round.bye) return answer(tournament, who);
  if (!round.bye.canCancel) return tooLate();
  if (who.kind === "registration") {
    who.rounds = await saveRegistrationRounds(tournament.id, who.id, (rounds) => rounds.filter((n) => n !== round.round));
    return answer(tournament, who);
  }
  await db.$transaction(async (tx) => {
    const row = await roundForBye(tx, tournament.id, round.round);
    if ((await lockRound(tx, row.id)) !== "PENDING") exit(tooLate());
    await tx.excludedRound.deleteMany({ where: { playerId: who.playerId, roundId: row.id, requestedBy: "PLAYER" } });
  });
  publishHall(tournament.id);
  return answer(tournament, who);
});
