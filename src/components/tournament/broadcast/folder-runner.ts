// The running broadcast of a folder, without React: look, send what changed,
// keep what could not be sent for the next look.

import { batchesOf, emptyFolderState, fingerprint, scanFolder, textOf, type FolderFile, type FolderState } from "@/lib/broadcast/folder-scan";
import { nextPollMs } from "@/lib/broadcast/backoff";
import { ALIVE_MS } from "@/lib/broadcast/phase";
import { parseLiveChessAddress } from "@/lib/broadcast/livechess/address";
import type { ApiResult } from "@/lib/client/api-fetch";

/** Below the 2 MB the server takes in one request, with room for letters of several bytes. */
export const BATCH_LENGTH = 600_000;
/** A game without a pairing is offered again: the round may be paired, or the colours put right, meanwhile. */
const UNMATCHED_AGAIN_MS = 30_000;

export type FolderProblem =
  /** The server was not reached; the next look tries again. */
  | "offline"
  /** The folder is gone or renamed. */
  | "folderGone"
  /** The browser wants to be asked again. */
  | "permission"
  /** Paused here or on another device. */
  | "paused"
  /** Signed out, no longer allowed, or the source was deleted. */
  | "refused";

export interface LookResult {
  /** Something reached the server. */
  sent: boolean;
  problem: FolderProblem | null;
  /** The server's own words, where it gave any. */
  message?: string;
}

export interface RunnerDeps {
  list: () => Promise<FolderFile[]>;
  push: (pgn: string) => Promise<ApiResult<undefined>>;
  /** Tells the server that the source is still read. */
  alive?: () => Promise<ApiResult<undefined>>;
  /** Seconds between two looks. */
  seconds?: number;
  /** Keeps what the server has, for a reload. */
  save: (sent: Record<string, string>) => void;
  now?: () => number;
  /** What `list` gives is never half written (LiveChess): fewer moves are a move taken back. */
  whole?: boolean;
}

export class FolderRunner {
  readonly state: FolderState = emptyFolderState();
  private readonly pending = new Set<string>();
  private unmatchedAt = 0;
  private busy = false;
  private failures = 0;
  private nextAt = 0;
  private toldAt = 0;

  constructor(
    private readonly deps: RunnerDeps,
    private readonly sent: Record<string, string>,
  ) {}

  /** Games the server could not match, by their players: sent again now and then. */
  offerAgain(unmatched: ReadonlySet<string>): void {
    const now = this.now();
    if (unmatched.size === 0 || now - this.unmatchedAt < UNMATCHED_AGAIN_MS) return;
    this.unmatchedAt = now;
    for (const g of this.state.games.values()) if (unmatched.has(playersKey(g.game.whiteName, g.game.blackName))) this.pending.add(g.key);
  }

  /** One look. Null while the last one is still under way. */
  async look(): Promise<LookResult | null> {
    // After failures in a row less often, until it works again.
    if (this.busy || (this.failures > 0 && this.now() < this.nextAt)) return null;
    this.busy = true;
    try {
      const result = await this.lookNow();
      this.failures = result.problem === "offline" || result.problem === "folderGone" ? this.failures + 1 : 0;
      this.nextAt = this.now() + nextPollMs(this.deps.seconds ?? 5, this.failures);
      return result;
    } finally {
      this.busy = false;
    }
  }

  private async lookNow(): Promise<LookResult> {
    let files: FolderFile[];
    try {
      files = await this.deps.list();
    } catch (err) {
      return { sent: false, problem: err instanceof DOMException && err.name === "NotAllowedError" ? "permission" : "folderGone" };
    }
    for (const key of await scanFolder(this.state, files, this.now(), this.deps.whole)) {
      if (this.sent[key] !== fingerprint(this.state.games.get(key)!.pgn)) this.pending.add(key);
    }
    let sent = false;
    for (const batch of batchesOf([...this.pending].map((key) => this.state.games.get(key)!), BATCH_LENGTH)) {
      let answer: ApiResult<undefined>;
      try {
        answer = await this.deps.push(textOf(batch));
      } catch {
        return { sent, problem: "offline" };
      }
      if (!answer.ok) {
        if (answer.body?.code === "SOURCE_PAUSED") return { sent, problem: "paused" };
        const refused = [401, 403, 404].includes(answer.status);
        return { sent, problem: refused ? "refused" : "offline", message: answer.error };
      }
      for (const g of batch) {
        this.pending.delete(g.key);
        this.sent[g.key] = fingerprint(g.pgn);
      }
      this.deps.save(this.sent);
      sent = true;
      this.toldAt = this.now();
    }
    if (this.deps.alive && this.now() - this.toldAt >= ALIVE_MS) {
      try {
        const answer = await this.deps.alive();
        if (!answer.ok) return { sent, problem: answer.body?.code === "SOURCE_PAUSED" ? "paused" : [401, 403, 404].includes(answer.status) ? "refused" : "offline", message: answer.error };
        this.toldAt = this.now();
      } catch {
        return { sent, problem: "offline" };
      }
    }
    return { sent, problem: null };
  }

  private now(): number {
    return (this.deps.now ?? Date.now)();
  }
}

/** A LiveChess on the arbiter's own computer is read here, as a folder is; any other by the server. */
export const isReadHere = (source: { kind: string; url: string | null }): boolean =>
  source.kind === "LOCAL_FOLDER" || (source.kind === "LIVECHESS" && !!parseLiveChessAddress(source.url ?? "")?.local);

export const playersKey = (white: string | null, black: string | null): string => `${white ?? ""}|${black ?? ""}`;
