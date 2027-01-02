/**
 * One word for everything a table, a pairing list or a starting list shows of
 * a tournament: it changes when they do. Open pages ask for it every two
 * seconds and read themselves again only then. Many readers at once cost one
 * read a second. Results the public must not see yet do not change it.
 */
import { loadStageLinks } from "@/lib/follow-up/links";
import { createHash } from "node:crypto";
import { db } from "@/lib/db";
import type { BroadcastView } from "@/lib/broadcast/view";
import { withheldResults, withoutWithheld } from "@/lib/broadcast/withheld";

const FRESH_MS = 1_000;
const held = globalThis as typeof globalThis & { __liveVersions?: Map<string, { at: number; version: Promise<string> }> };
const store = (held.__liveVersions ??= new Map());

/** A tournament in several stages: all of them, for who goes on and the final table. */
async function readAll(tournamentId: string, view: BroadcastView): Promise<string> {
  const stages = (await loadStageLinks(tournamentId)).map((l) => l.id);
  if (stages.length < 2) return read(tournamentId, view);
  return createHash("sha1").update((await Promise.all(stages.map((id) => read(id, view)))).join()).digest("base64url").slice(0, 16);
}

async function read(tournamentId: string, view: BroadcastView): Promise<string> {
  const [withheld, tournament, stages, players, teams, rounds, games, boards] = await Promise.all([
    withheldResults(view, { tournamentId }),
    db.tournament.findUnique({ where: { id: tournamentId }, select: { status: true, sortingDisplay: true, rounds: true, sortStartRankAuto: true } }),
    db.stage.findMany({ where: { tournamentId }, orderBy: { index: "asc" }, select: { id: true, status: true } }),
    db.player.findMany({ where: { tournamentId }, orderBy: { id: "asc" }, select: { id: true, name: true, startingRank: true, active: true, group: true, pointsAdd: true, ratingNational: true, ratingInternational: true } }),
    db.team.findMany({ where: { tournamentId }, orderBy: { id: "asc" }, select: { id: true, name: true, startingRank: true, active: true } }),
    db.round.findMany({ where: { tournamentId, status: { not: "PENDING" } }, orderBy: { id: "asc" }, select: { id: true, status: true } }),
    db.pairing.findMany({ where: { round: { tournamentId } }, orderBy: { id: "asc" }, select: { id: true, whitePlayerId: true, blackPlayerId: true, boardNumber: true, result: true, encounterResults: true } }),
    db.boardPairing.findMany({ where: { teamPairing: { round: { tournamentId } } }, orderBy: { id: "asc" }, select: { id: true, whitePlayerId: true, blackPlayerId: true, result: true, officialResult: true } }),
  ]);
  const seen = {
    tournament,
    stages,
    players,
    teams,
    rounds: withheld.size > 0 ? rounds.map((r) => r.id) : rounds,
    games: games.map((g) => withoutWithheld(g, withheld)),
    boards: boards.map((b) => (withheld.has(b.id) ? { ...b, result: null, officialResult: null } : b)),
  };
  return createHash("sha1").update(JSON.stringify(seen)).digest("base64url").slice(0, 16);
}

export function liveVersion(tournamentId: string, view: BroadcastView): Promise<string> {
  const key = `${tournamentId}|${view.cutoff === null ? "now" : "delayed"}`;
  const kept = store.get(key);
  if (kept && Date.now() - kept.at < FRESH_MS) return kept.version;
  const entry = { at: Date.now(), version: readAll(tournamentId, view) };
  store.set(key, entry);
  entry.version.catch(() => store.delete(key));
  if (store.size > 200) for (const [k, v] of store) if (Date.now() - v.at > FRESH_MS) store.delete(k);
  return entry.version;
}
