// In-process PGN poller. Started from src/instrumentation.ts (same lifecycle
// as the other crons). Single-replica only — same documented caveat as
// src/lib/jobs/runner.ts.
//
// Every half second the tick asks the ACTIVE PGN_URL and LIVECHESS sources that
// are due per their pollSeconds and runs fetch → ingest: each source on its own,
// never twice at a time, less often after failures in a row (backoff.ts). A LiveChess on "localhost" is the
// arbiter's own computer: their browser reads it (sources/[sourceId]/push). One JobRun row is written per source
// *activation* (not per poll) for the admin job log; per-poll lines append to
// that row's output.

import { db } from "@/lib/db";
import { assertAllowedBroadcastUrl, BroadcastFetchError, fetchPgn, type FetchPgnResult } from "./fetch-pgn";
import { nextPollMs } from "./backoff";
import { markInterrupted, sourceSeen } from "./seen";
import { ingestPgnText } from "./ingest";
import { parseLiveChessAddress } from "./livechess/address";
import { LiveChessReader, platformLiveChess } from "./livechess/reader";

const TICK_MS = 500;
/** Without a source to poll the database is asked this often. */
const IDLE_MS = 3_000;
/** An answer without changes is noted this often: it says that the source is there. */
const SEEN_MS = 5_000;
const SILENT_CHECK_MS = 2_000;
const SAME_TEXT_AGAIN_MS = 30_000;
const MAX_RUN_OUTPUT = 64 * 1024;

let timer: NodeJS.Timeout | null = null;
let ticking = false;
let idleUntil = 0;
let silentCheckAt = 0;

/** When each source was asked last, and how often it failed since. */
const asked = new Map<string, { at: number; failures: number; seenAt: number; busy: boolean; text: string | null }>();

interface ActivationRun {
  jobRunId: string;
  output: string;
}

// JobRun per activation, keyed by source id. In-memory: after a process
// restart a fresh activation row is started and the old one stays RUNNING —
// acceptable for an admin log, noted here.
const activations = new Map<string, ActivationRun>();

/** The open LiveChess of each source, with the text it gave last. */
const liveChess = new Map<string, { url: string; reader: LiveChessReader; text: string | null; at: number }>();

function closeLiveChess(sourceId: string): void {
  liveChess.get(sourceId)?.reader.close();
  liveChess.delete(sourceId);
}

export function startBroadcastPoller(): void {
  if (timer) return;
  timer = setInterval(() => {
    void tick().catch((err) => console.error("[Broadcast] poll tick failed:", err));
  }, TICK_MS);
  timer.unref?.();
  console.log("[Broadcast] PGN poller started (0.5s tick)");
}

/** A source was added or resumed: asked at the next tick. */
export function wakeBroadcastPoller(): void {
  idleUntil = 0;
}

/** Test/shutdown hook. */
export function stopBroadcastPoller(): void {
  if (timer) clearInterval(timer);
  timer = null;
  ticking = false;
  idleUntil = 0;
  silentCheckAt = 0;
  asked.clear();
  for (const sourceId of [...liveChess.keys()]) closeLiveChess(sourceId);
}

/** Exported for tests. Resolves when the sources asked have answered; the timer does not wait for that. */
export async function tick(): Promise<void> {
  if (ticking) return; // a slow previous tick is still running
  if (Date.now() < idleUntil) return;
  ticking = true;
  let polls: Promise<void>[] = [];
  try {
    if (Date.now() - silentCheckAt >= SILENT_CHECK_MS) {
      silentCheckAt = Date.now();
      await markInterrupted();
    }
    const active = await db.broadcastSource.findMany({
      where: { status: "ACTIVE", kind: { in: ["PGN_URL", "LIVECHESS"] } },
      select: {
        id: true,
        kind: true,
        url: true,
        pollSeconds: true,
        lastPolledAt: true,
        lastModified: true,
        lastError: true,
        lastSeenAt: true,
        interruptedAt: true,
        tournamentId: true,
      },
    });

    const sources = active.filter((s) => s.kind !== "LIVECHESS" || !parseLiveChessAddress(s.url ?? "")?.local);

    const activeIds = new Set(sources.map((s) => s.id));
    for (const [sourceId, run] of activations) {
      if (!activeIds.has(sourceId)) await finalizeActivation(sourceId, run);
    }
    for (const sourceId of [...liveChess.keys()]) if (!activeIds.has(sourceId)) closeLiveChess(sourceId);

    const now = Date.now();
    idleUntil = sources.length === 0 ? now + IDLE_MS : 0;
    for (const id of asked.keys()) if (!activeIds.has(id)) asked.delete(id);
    polls = sources.flatMap((s) => {
      const state = asked.get(s.id) ?? { at: s.lastPolledAt?.getTime() ?? 0, failures: 0, seenAt: 0, busy: false, text: null };
      asked.set(s.id, state);
      // A few milliseconds early rather than half a second late.
      if (state.busy || now - state.at < nextPollMs(s.pollSeconds, state.failures) - 50) return [];
      state.at = now;
      state.busy = true;
      return [
        pollSource(s, state)
          .then((ok) => void (state.failures = ok ? 0 : state.failures + 1))
          .finally(() => void (state.busy = false)),
      ];
    });
  } finally {
    ticking = false;
  }
  await Promise.all(polls);
}

type PollableSource = {
  id: string;
  kind: string;
  url: string | null;
  lastModified: string | null;
  lastError: string | null;
  lastSeenAt: Date | null;
  interruptedAt: Date | null;
  tournamentId: string;
};

/** The games of a LiveChess in the server's network, unless they are the same as last time. */
async function fetchLiveChess(source: { id: string; url: string }): Promise<FetchPgnResult> {
  const address = parseLiveChessAddress(source.url);
  if (!address) throw new BroadcastFetchError("INVALID_URL", `invalid LiveChess address: ${source.url}`);
  assertAllowedBroadcastUrl(address.base);
  if (liveChess.get(source.id)?.url !== source.url) {
    closeLiveChess(source.id);
    liveChess.set(source.id, { url: source.url, reader: new LiveChessReader(address, platformLiveChess), text: null, at: 0 });
  }
  const open = liveChess.get(source.id)!;
  let text: string;
  try {
    text = (await open.reader.read()).games.map((g) => g.pgn.trim()).join("\n\n");
  } catch (err) {
    throw new BroadcastFetchError("NETWORK", err instanceof Error ? err.message : String(err));
  }
  // Games that wait for a pairing are offered again now and then.
  if (text === "" || (text === open.text && Date.now() - open.at < SAME_TEXT_AGAIN_MS)) return { status: "not-modified" };
  open.text = text;
  open.at = Date.now();
  return { status: "ok", text, lastModified: null };
}

/** False: it did not answer, or not as it should. */
async function pollSource(source: PollableSource, state: { seenAt: number; text: string | null }): Promise<boolean> {
  const run = await ensureActivation(source);
  const log = (line: string) => appendOutput(run, line);

  try {
    if (!source.url) throw new BroadcastFetchError("INVALID_URL", "source has no URL");
    const result = source.kind === "LIVECHESS" ? await fetchLiveChess({ id: source.id, url: source.url }) : await fetchPgn(source.url, { ifModifiedSince: source.lastModified });
    const now = Date.now();
    // The same file again: nothing to compare, now and then all the same (a game may wait for its pairing).
    const same = result.status === "ok" && source.kind === "PGN_URL" && result.text === state.text && now - state.seenAt < SAME_TEXT_AGAIN_MS;
    if (result.status === "not-modified" || same) {
      if (source.lastError !== null || source.interruptedAt !== null || !source.lastSeenAt || now - source.lastSeenAt.getTime() >= SEEN_MS) await sourceSeen(source);
      return true;
    }
    await ingestPgnText(source.id, result.text, { log });
    state.text = result.text;
    state.seenAt = now;
    if (result.lastModified !== source.lastModified) {
      await db.broadcastSource.update({
        where: { id: source.id },
        data: { lastModified: result.lastModified },
      });
    }
    await flushOutput(run);
    return true;
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    log(`ERROR: ${message}`);
    // Fetch problems are often transient (venue Wi-Fi) — keep polling and
    // surface lastError; only a vanished source row stops the loop.
    const transient = err instanceof BroadcastFetchError && err.code !== "INVALID_URL" && err.code !== "BLOCKED_URL";
    await db.broadcastSource
      .update({
        where: { id: source.id },
        data: {
          lastPolledAt: new Date(),
          lastError: message,
          ...(transient ? {} : { status: "ERROR" }),
        },
      })
      .catch(() => activations.delete(source.id));
    await flushOutput(run);
    return false;
  }
}

async function ensureActivation(source: PollableSource): Promise<ActivationRun> {
  const existing = activations.get(source.id);
  if (existing) return existing;
  const row = await db.jobRun.create({
    data: {
      kind: "BROADCAST_POLL",
      trigger: "CRON",
      status: "RUNNING",
      metadata: { sourceId: source.id, tournamentId: source.tournamentId },
    },
    select: { id: true },
  });
  const run: ActivationRun = { jobRunId: row.id, output: "" };
  appendOutput(run, `polling activated for source ${source.id}`);
  activations.set(source.id, run);
  return run;
}

function appendOutput(run: ActivationRun, line: string): void {
  run.output += `[${new Date().toISOString()}] ${line}\n`;
  if (run.output.length > MAX_RUN_OUTPUT) {
    run.output = run.output.slice(run.output.length - MAX_RUN_OUTPUT);
  }
}

async function flushOutput(run: ActivationRun): Promise<void> {
  await db.jobRun
    .update({ where: { id: run.jobRunId }, data: { output: run.output } })
    .catch(() => {});
}

async function finalizeActivation(sourceId: string, run: ActivationRun): Promise<void> {
  activations.delete(sourceId);
  appendOutput(run, "polling deactivated (source paused, errored, or removed)");
  await db.jobRun
    .update({
      where: { id: run.jobRunId },
      data: { status: "SUCCESS", finishedAt: new Date(), output: run.output },
    })
    .catch(() => {});
}
