// Reads the games of a DGT LiveChess 2, in the browser of the arbiter or on
// the server. Checked against LiveChess 2.2.11 (fixtures/real/dgt-livechess-ws).
//
// A web service is a folder of files: tournament.json, round-<n>/index.json,
// round-<n>/game-<m>.pgn. Otherwise LiveChess is asked over its WebSocket, as
// its own viewer does: `session`, `tournaments`, `round` (counted from 0), and
// the feed `livegame` with the moves. Only reads; both give the same PGN.

import type { FolderFile } from "../folder-scan";
import type { LiveChessAddress } from "./address";
import { parseMultiGamePgn } from "../parse";
import { BOARD_STATE_TAG, type BoardState } from "../phase";
import { gamesWithoutBoard, type EBoard } from "./boards";
import { livegamePgn, type LiveGameMessage, type LivePairing } from "./pgn";

export interface LiveChessSocket {
  send(text: string): void;
  close(): void;
  onopen: (() => void) | null;
  onmessage: ((event: { data: unknown }) => void) | null;
  onerror: (() => void) | null;
  onclose: (() => void) | null;
}

export interface LiveChessDeps {
  fetch: (url: string, init: RequestInit) => Promise<Response>;
  socket: (url: string) => LiveChessSocket;
}

export interface LiveChessGame {
  /** "round-1/game-3.pgn" */
  name: string;
  pgn: string;
}

export interface LiveChessRead {
  tournaments: { uuid: string; name: string }[];
  /** The one the games are of. */
  tournament: string | null;
  games: LiveChessGame[];
}

const TIMEOUT_MS = 5_000;
/** Files asked for at a time. */
const AT_ONCE = 8;
const FILE_MAX_LENGTH = 1_000_000;
/** A round without pairings is asked for again after this long. */
const EMPTY_ROUND_MS = 5_000;

export class LiveChessReader {
  private readonly rounds = new Map<number, { state: string; games: LiveChessGame[] }>();
  private connection: Connection | null = null;

  constructor(
    private readonly address: LiveChessAddress,
    private readonly deps: LiveChessDeps,
  ) {}

  /** Every game LiveChess has now. Throws when it does not answer; the next read connects again. */
  async read(): Promise<LiveChessRead> {
    if (this.address.service) return this.readService(this.address.service);
    try {
      this.connection ??= await Connection.open(this.deps, `${this.address.base.replace(/^http/, "ws")}/api/v1.0`);
      return await this.connection.read(this.address.tournament);
    } catch (err) {
      this.close();
      throw err;
    }
  }

  close(): void {
    this.connection?.close();
    this.connection = null;
  }

  private async readService(folder: string): Promise<LiveChessRead> {
    const tournament = JSON.parse((await this.file(`${folder}/tournament.json`)) ?? "null") as { rounds?: { count?: number; live?: number }[] } | null;
    if (!Array.isArray(tournament?.rounds)) throw new Error("no LiveChess web service");
    for (const [i, round] of tournament.rounds.entries()) {
      const count = Math.min(Number(round?.count) || 0, 1000);
      if (count === 0) {
        this.rounds.delete(i);
        continue;
      }
      // A round without running games is read again only when its line changes.
      const state = `${count}|${round.live}`;
      if (!round.live && this.rounds.get(i)?.state === state) continue;
      const names = Array.from({ length: count }, (_, n) => `round-${i + 1}/game-${n + 1}.pgn`);
      const running = await this.file(`${folder}/round-${i + 1}/index.json`).then((t) => (JSON.parse(t ?? "null") as { pairings?: { live?: boolean; result?: string | null }[] } | null)?.pairings ?? []).catch(() => []);
      const off = (n: number) => running[n]?.live === false && [undefined, null, "", "*"].includes(running[n].result);
      const games: LiveChessGame[] = [];
      for (let from = 0; from < count; from += AT_ONCE) {
        const some = names.slice(from, from + AT_ONCE);
        const texts = await Promise.all(some.map((name) => this.file(`${folder}/${name}`)));
        some.forEach((name, n) => texts[n] && games.push({ name, pgn: off(from + n) ? `[${BOARD_STATE_TAG} "OFF"]\n${texts[n]}` : texts[n] }));
      }
      this.rounds.set(i, { state, games });
    }
    return { tournaments: [], tournament: null, games: [...this.rounds].sort(([a], [b]) => a - b).flatMap(([, r]) => r.games) };
  }

  /** Null: not there (a pairing without a game yet). */
  private async file(url: string): Promise<string | null> {
    const res = await this.deps.fetch(url, { cache: "no-store", credentials: "omit", redirect: "error", signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (res.status === 404) return null;
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const text = await res.text();
    if (text.length > FILE_MAX_LENGTH) throw new Error("file too large");
    return text;
  }
}

/** The open WebSocket with the games it has told so far. */
class Connection {
  private id = 0;
  private gone = false;
  private readonly waiting = new Map<number, { resolve: (param: unknown) => void; reject: (err: Error) => void; timer: ReturnType<typeof setTimeout> }>();
  private readonly games = new Map<string, LiveGameMessage>();
  private subscribed = "";
  private readonly emptyAt = new Map<string, number>();
  private onFeed: (() => void) | null = null;

  private constructor(private readonly socket: LiveChessSocket) {
    socket.onmessage = (event) => this.take(event.data);
    socket.onclose = socket.onerror = () => this.fail();
  }

  static async open(deps: LiveChessDeps, url: string): Promise<Connection> {
    const socket = deps.socket(url);
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => {
        reject(new Error("LiveChess does not answer"));
        socket.close();
      }, TIMEOUT_MS);
      socket.onopen = () => (clearTimeout(timer), resolve());
      socket.onerror = socket.onclose = () => (clearTimeout(timer), reject(new Error("LiveChess not reachable")));
    });
    const connection = new Connection(socket);
    // `randomUUID` only exists on https and localhost.
    await connection.call("session", { uuid: `00000000-0000-4000-8000-${Math.floor(Math.random() * 2 ** 48).toString(16).padStart(12, "0")}` });
    return connection;
  }

  async read(wanted: string | null): Promise<LiveChessRead> {
    const listed = ((await this.call("tournaments", {})) ?? []) as { uuid?: string; description?: string; name?: string; rounds?: number }[];
    const known = listed.filter((t): t is typeof t & { uuid: string } => typeof t?.uuid === "string");
    const tournaments = known.map((t) => ({ uuid: t.uuid, name: t.description || t.name || t.uuid }));
    const chosen = wanted ? known.find((t) => t.uuid === wanted) : known[0];
    if (!chosen) return { tournaments, tournament: null, games: [] };

    const pairings: { round: number; pairing: LivePairing & { uuid: string } }[] = [];
    for (let nr = 0; nr < Math.min(Number(chosen.rounds) || 0, 100); nr++) {
      const key = `${chosen.uuid}:${nr}`;
      if (Date.now() - (this.emptyAt.get(key) ?? 0) < EMPTY_ROUND_MS) continue;
      const round = (await this.call("round", { uuid: chosen.uuid, nr })) as { pairings?: LivePairing[] } | null;
      if (!round?.pairings?.length) this.emptyAt.set(key, Date.now());
      for (const pairing of round?.pairings ?? []) {
        if (typeof pairing?.uuid === "string") pairings.push({ round: nr + 1, pairing: { ...pairing, uuid: pairing.uuid } });
      }
    }
    await this.follow(pairings.map((p) => p.pairing.uuid));
    const text = (p: (typeof pairings)[number], board: BoardState | null = null) => livegamePgn(chosen.description || chosen.name || "", p.round, p.pairing, this.games.get(p.pairing.uuid), board);
    const open = pairings.filter((p) => !p.pairing.result && !this.games.get(p.pairing.uuid)?.result);
    const running = open.filter((p) => p.pairing.live !== false);
    // An older LiveChess may not know the call: then nothing is said about the boards.
    const boards = running.length === 0 ? null : ((await this.call("eboards", {}).catch(() => null)) as EBoard[] | null);
    const lost = gamesWithoutBoard(Array.isArray(boards) ? boards : null, new Map(running.map((p) => [p.pairing.uuid, () => parseMultiGamePgn(text(p))[0]?.currentFen ?? ""])));
    const stopped = new Set(open.filter((p) => p.pairing.live === false).map((p) => p.pairing.uuid));
    return {
      tournaments,
      tournament: chosen.uuid,
      games: pairings.map((p) => ({
        name: `round-${p.round}/game-${p.pairing.nr ?? 0}.pgn`,
        pgn: text(p, stopped.has(p.pairing.uuid) ? "OFF" : lost.has(p.pairing.uuid) ? "LOST" : null),
      })),
    };
  }

  close(): void {
    this.gone = true;
    this.socket.close();
    this.fail();
  }

  /** The moves of these games from now on; waits for the first answer. */
  private async follow(uuids: string[]): Promise<void> {
    const key = uuids.join();
    if (key === this.subscribed) return;
    if (uuids.length > 0) {
      let timer: ReturnType<typeof setTimeout> | undefined;
      const told = new Promise<void>((resolve) => {
        this.onFeed = resolve;
        timer = setTimeout(resolve, TIMEOUT_MS);
      });
      await this.call("subscribe", { feed: "livegame", id: 0, param: { uuids } });
      await told;
      clearTimeout(timer);
    }
    this.subscribed = key;
  }

  private call(call: string, param: unknown): Promise<unknown> {
    if (this.gone) return Promise.reject(new Error("LiveChess closed the connection"));
    const id = ++this.id;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.waiting.delete(id);
        reject(new Error(`LiveChess does not answer "${call}"`));
      }, TIMEOUT_MS);
      this.waiting.set(id, { resolve, reject, timer });
      this.socket.send(JSON.stringify({ id, call, param }));
    });
  }

  private take(data: unknown): void {
    let message: { response?: string; id?: number; param?: unknown };
    try {
      message = JSON.parse(String(data));
    } catch {
      return;
    }
    if (message?.response === "feed") {
      for (const game of Array.isArray(message.param) ? (message.param as (LiveGameMessage | null)[]) : []) {
        if (typeof game?.uuid === "string") this.games.set(game.uuid, game);
      }
      this.onFeed?.();
      return;
    }
    const caller = this.waiting.get(message?.id ?? -1);
    if (!caller) return;
    this.waiting.delete(message.id!);
    clearTimeout(caller.timer);
    if (message.response === "error") caller.reject(new Error(String((message.param as { message?: string } | null)?.message ?? "LiveChess error")));
    else caller.resolve(message.param);
  }

  private fail(): void {
    this.gone = true;
    for (const { reject, timer } of this.waiting.values()) {
      clearTimeout(timer);
      reject(new Error("LiveChess closed the connection"));
    }
    this.waiting.clear();
  }
}

/** The games as the files of a folder, for the broadcast that runs in the browser. */
export function asFolderFiles(games: readonly LiveChessGame[]): FolderFile[] {
  return games.map(({ name, pgn }) => {
    const bytes = new TextEncoder().encode(pgn);
    // Another text of the same length is another "time".
    const stamp = bytes.reduce((h, b) => Math.imul(h ^ b, 0x01000193), 0x811c9dc5);
    return { name: name.replace("/", "-"), size: bytes.length, lastModified: stamp, read: async () => bytes };
  });
}

export const platformLiveChess: LiveChessDeps = {
  fetch: (url, init) => fetch(url, init),
  socket: (url) => new WebSocket(url) as unknown as LiveChessSocket,
};

/** Whether LiveChess answers at this address, and with how many games. */
export async function probeLiveChess(address: LiveChessAddress, deps: LiveChessDeps = platformLiveChess): Promise<{ ok: boolean; games?: number; error?: string }> {
  const reader = new LiveChessReader(address, deps);
  try {
    return { ok: true, games: (await reader.read()).games.length };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  } finally {
    reader.close();
  }
}
