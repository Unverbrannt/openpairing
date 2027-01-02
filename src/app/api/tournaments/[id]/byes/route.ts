import { NextResponse } from "next/server";
import { getTranslations } from "next-intl/server";
import { authed, exit, parseBody, route, validate } from "@/lib/api/route";
import { logAudit, userActor } from "@/lib/audit";
import { requireTournamentAccess, requireTournamentReadAccess } from "@/lib/auth-helpers";
import { createAutoBackup } from "@/lib/backup";
import { previewByeRules, removeBye, setBye, writeByeRules } from "@/lib/byes/arbiter";
import { byeRulesOf, offersByes } from "@/lib/byes/rules";
import { loadByeBoard, loadByeRounds } from "@/lib/byes/store";
import { db } from "@/lib/db";
import { publishHall } from "@/lib/hall/hub";
import { notifyByeChanged } from "@/lib/notify/bye-changed";
import { fireRoundChanged, snapshotRoundPush } from "@/lib/push/change";
import { ROUND_WRITE_TX } from "@/lib/tx-policy";
import { byeRemoveSchema, byeRulesPutSchema, byeSetSchema } from "@/lib/validations/byes";

type Params = { id: string };
const INVALID = { ns: "common", key: "validationFailed" } as const;

async function swiss(id: string) {
  const tournament = await db.tournament.findUniqueOrThrow({ where: { id } });
  if (offersByes(tournament)) return tournament;
  const t = await getTranslations("apiError");
  return exit(NextResponse.json({ error: t("byeRequestsNotAvailable") }, { status: 409 }));
}

/** The rules, the rounds and every bye (docs/plans/profile-broadcast-statistics.md, step 4). */
export const GET = route<Params>("GET /api/tournaments/[id]/byes", { ns: "common" }, async (_request, { id }) => {
  authed(await requireTournamentReadAccess(id));
  const tournament = await swiss(id);
  const [rounds, byes] = await Promise.all([loadByeRounds(db, tournament), loadByeBoard(tournament)]);
  return NextResponse.json({ rules: byeRulesOf(tournament), cutoffHours: tournament.byeRequestCutoffHours, rounds, byes });
});

/** New rules; `preview` lists the byes they would change. */
export const PUT = route<Params>("PUT /api/tournaments/[id]/byes", { ns: "common" }, async (request, { id }) => {
  const { session } = authed(await requireTournamentAccess(id));
  const body = await parseBody(request, byeRulesPutSchema, INVALID);
  const tournament = await swiss(id);
  const changes = await previewByeRules(tournament, body.rules);
  if (body.preview) return NextResponse.json({ changes });
  if (body.applyToPaired && changes.some((c) => c.paired)) await createAutoBackup(id, "PAIRING_EDITED");
  await db.$transaction(async (tx) => {
    await writeByeRules(tx, tournament, body);
    await logAudit(
      {
        tournamentId: id,
        actor: userActor(session),
        type: "TOURNAMENT_SETTINGS_UPDATED",
        entity: { type: "tournament", id },
        before: { byeRules: tournament.byeRules, byeRequestCutoffHours: tournament.byeRequestCutoffHours },
        after: { byeRules: JSON.stringify(body.rules), byeRequestCutoffHours: body.cutoffHours },
        meta: { applyToPaired: body.applyToPaired === true, byes: changes.length },
      },
      tx,
    );
  }, ROUND_WRITE_TX);
  publishHall(id);
  return NextResponse.json({ changes });
});

/** Enters or changes a bye, after the deadline and against the rules too. A paired round asks what becomes of the game. */
export const POST = route<Params>("POST /api/tournaments/[id]/byes", { ns: "common" }, async (request, { id }) => {
  const { session } = authed(await requireTournamentAccess(id));
  const body = await parseBody(request, byeSetSchema, INVALID);
  const tournament = await swiss(id);
  const t = await getTranslations("byes");
  const player = await db.player.findFirst({ where: { id: body.playerId, tournamentId: id, active: true }, select: { id: true, name: true } });
  if (!player || body.roundNumber > tournament.rounds) return NextResponse.json({ error: (await getTranslations("apiError"))(player ? "roundNotFound" : "playerNotFound") }, { status: 404 });
  const round = await db.round.findUnique({ where: { tournamentId_roundNumber: { tournamentId: id, roundNumber: body.roundNumber } }, select: { id: true, status: true } });
  const paired = round && round.status !== "PENDING";
  if (paired && (body.decision || body.confirmScored)) await createAutoBackup(id, "PAIRING_EDITED", body.roundNumber);
  const pushBefore = paired ? await snapshotRoundPush(round.id) : null;
  const outcome = await db.$transaction(async (tx) => {
    const done = await setBye(tx, tournament, body);
    if (done.kind === "ok") {
      await logAudit(
        {
          tournamentId: id,
          actor: userActor(session),
          type: "BYE_ASSIGNED",
          entity: { type: "player", id: player.id },
          before: done.before ?? undefined,
          after: { points: body.points },
          meta: { name: player.name, roundNumber: body.roundNumber, ...(body.decision ? { decision: body.decision } : {}) },
        },
        tx,
      );
    }
    return done;
  }, ROUND_WRITE_TX);
  if (outcome.kind === "decide") return NextResponse.json({ error: t("decide.intro", { opponent: outcome.opponent }), code: "BYE_DECISION", opponent: outcome.opponent, free: outcome.free }, { status: 409 });
  if (outcome.kind === "refused") return NextResponse.json({ error: t(`arbiterRefusal.${outcome.reason}`), code: outcome.reason }, { status: 409 });
  if (outcome.paired) fireRoundChanged(pushBefore, outcome.roundId);
  publishHall(id);
  if (!outcome.pending) void notifyByeChanged({ tournamentId: id, playerId: player.id, roundNumber: body.roundNumber, points: body.points });
  return NextResponse.json({ ok: true, pending: outcome.pending });
});

/** Takes a bye back while the round is not paired. */
export const DELETE = route<Params>("DELETE /api/tournaments/[id]/byes", { ns: "common" }, async (request, { id }) => {
  const { session } = authed(await requireTournamentAccess(id));
  const { playerId, roundNumber } = validate(byeRemoveSchema, Object.fromEntries(new URL(request.url).searchParams), INVALID);
  await swiss(id);
  const t = await getTranslations("byes");
  const outcome = await db.$transaction(async (tx) => {
    const done = await removeBye(tx, id, playerId, roundNumber);
    if (done.kind === "ok") await logAudit({ tournamentId: id, actor: userActor(session), type: "BYE_ASSIGNED", entity: { type: "player", id: playerId }, after: { points: null }, meta: { roundNumber, removed: true } }, tx);
    return done;
  }, ROUND_WRITE_TX);
  if (outcome.kind === "paired") return NextResponse.json({ error: t("arbiterRefusal.paired") }, { status: 409 });
  if (outcome.kind === "ok") {
    publishHall(id);
    void notifyByeChanged({ tournamentId: id, playerId, roundNumber, points: null });
  }
  return NextResponse.json({ ok: true });
});
