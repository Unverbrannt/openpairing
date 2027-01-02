"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { sortedGames, type FileIssue, type FolderFile, type FolderGame } from "@/lib/broadcast/folder-scan";
import { parseLiveChessAddress } from "@/lib/broadcast/livechess/address";
import { asFolderFiles, LiveChessReader, platformLiveChess } from "@/lib/broadcast/livechess/reader";
import { pushAlive, pushFolderGames } from "./folder-api";
import { askToRead, canReadFolders, listFolder, loadRecord, mayRead, pickFolder, saveRecord, type FolderHandle, type FolderRecord } from "./folder-access";
import { FolderRunner, playersKey, type FolderProblem } from "./folder-runner";

export type FolderPhase =
  | "loading"
  | "running"
  /** Known folder, but the browser wants a click before it is read again. */
  | "needsPermission"
  /** Another computer or browser set it up, or the folder was not remembered. */
  | "needsFolder"
  /** This browser cannot keep a folder open: files are chosen by hand. */
  | "byHand"
  | "paused";

export interface FolderView {
  games: FolderGame[];
  issues: { file: string; issue: FileIssue }[];
  lastLook: number | null;
  lastSent: number | null;
  problem: FolderProblem | null;
  message?: string;
}

const EMPTY: FolderView = { games: [], issues: [], lastLook: null, lastSent: null, problem: null };

/**
 * What the setup chose, handed once to the new source's row: the files of a
 * browser without folders, and the folder where the browser cannot store it.
 */
interface HandOver {
  folder: FolderHandle | null;
  files: FolderFile[];
}
const handedOver = new Map<string, HandOver>();
export const handOver = (sourceId: string, chosen: HandOver): void => void handedOver.set(sourceId, chosen);

/** Calls `tick` every `ms`, also while the tab is in the background. */
function startClock(ms: number, tick: () => void): () => void {
  if (typeof Worker !== "undefined") {
    const worker = new Worker(new URL("./folder-tick.worker.ts", import.meta.url));
    worker.onmessage = tick;
    worker.postMessage(ms);
    return () => worker.terminate();
  }
  const timer = setInterval(tick, ms);
  return () => clearInterval(timer);
}

/**
 * The broadcast of one source in this browser: a LOCAL_FOLDER, or a LiveChess on
 * this computer. Starts by itself when the folder is known and readable
 * (LiveChess: always); `onSent` refetches what the server
 * made of the games.
 */
export function useFolderBroadcast(options: {
  tournamentId: string;
  source: { id: string; kind: string; url: string | null; status: string; pollSeconds: number };
  /** The players of the games of this source the server could not match. */
  unmatched: ReadonlySet<string>;
  onSent: () => Promise<void>;
}) {
  const { tournamentId, source, unmatched, onSent } = options;
  const paused = source.status === "PAUSED";
  const liveUrl = source.kind === "LIVECHESS" ? source.url : null;
  const [record, setRecord] = useState<FolderRecord | null>(null);
  const [readable, setReadable] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [files, setFiles] = useState<FolderFile[] | null>(null);
  const [view, setView] = useState<FolderView>(EMPTY);
  const latest = useRef({ unmatched, onSent });
  useEffect(() => {
    latest.current = { unmatched, onSent };
  });

  useEffect(() => {
    let gone = false;
    void (async () => {
      const given = handedOver.get(source.id);
      const found = (await loadRecord(source.id)) ?? (given?.folder ? { sourceId: source.id, folder: given.folder, sent: {} } : null);
      const ok = found?.folder ? await mayRead(found.folder).catch(() => false) : false;
      if (gone) return;
      setRecord(found);
      setReadable(ok);
      setFiles(given && !given.folder ? given.files : null);
      handedOver.delete(source.id);
      setLoaded(true);
    })();
    return () => {
      gone = true;
    };
  }, [source.id]);

  const folder = readable ? (record?.folder ?? null) : null;
  const running = loaded && !paused && (liveUrl !== null || folder !== null || files !== null);

  useEffect(() => {
    if (!running) return;
    let stopped = false;
    const sent = record?.sent ?? {};
    const live = liveUrl === null ? null : new LiveChessReader(parseLiveChessAddress(liveUrl)!, platformLiveChess);
    const runner = new FolderRunner(
      {
        whole: live !== null,
        list: async () => (live ? asFolderFiles((await live.read()).games) : folder ? listFolder(folder) : Promise.resolve(files ?? [])),
        push: (pgn) => pushFolderGames(tournamentId, source.id, pgn),
        alive: () => pushAlive(tournamentId, source.id),
        seconds: source.pollSeconds,
        save: (next) => void (live ?? saveRecord({ sourceId: source.id, folder: record?.folder ?? null, sent: next })),
      },
      sent,
    );
    let stop = () => {};
    const look = async () => {
      runner.offerAgain(latest.current.unmatched);
      const result = await runner.look();
      if (!result || stopped) return;
      const now = Date.now();
      setView((v) => ({
        games: sortedGames(runner.state),
        issues: [...runner.state.files].flatMap(([file, s]) => (s.issue ? [{ file, issue: s.issue }] : [])),
        lastLook: now,
        lastSent: result.sent ? now : v.lastSent,
        problem: result.problem,
        message: result.message,
      }));
      if (result.problem === "permission") setReadable(false);
      // Signed out, or the source is gone: asking again every few seconds changes nothing.
      if (result.problem === "refused") stop();
      if (result.sent || result.problem === "paused" || result.problem === "refused") await latest.current.onSent().catch(() => {});
    };
    void look();
    stop = startClock(source.pollSeconds * 1000, () => void look());
    // Leaving the page ends the broadcast: the browser asks first.
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    if (folder || live) window.addEventListener("beforeunload", warn);
    return () => {
      stopped = true;
      stop();
      live?.close();
      window.removeEventListener("beforeunload", warn);
    };
  }, [running, liveUrl, folder, files, record, tournamentId, source.id, source.pollSeconds]);

  const takeFolder = useCallback(
    async (next: FolderHandle) => {
      const own = { sourceId: source.id, folder: next, sent: record?.sent ?? {} };
      await saveRecord(own);
      setRecord(own);
      setReadable(true);
    },
    [record, source.id],
  );

  const phase: FolderPhase = !loaded
    ? "loading"
    : paused
      ? "paused"
      : running
        ? folder || liveUrl !== null
          ? "running"
          : "byHand"
        : record?.folder
          ? "needsPermission"
          : canReadFolders()
            ? "needsFolder"
            : "byHand";

  return {
    phase,
    view,
    folderName: record?.folder?.name ?? null,
    /** The browser's own question, on a click. False: refused. */
    allow: async (): Promise<boolean> => {
      const ok = record?.folder ? await askToRead(record.folder) : false;
      setReadable(ok);
      return ok;
    },
    chooseFolder: async (): Promise<void> => {
      const next = await pickFolder();
      if (next) await takeFolder(next);
    },
    chooseFiles: (next: FolderFile[]) => setFiles(next),
  };
}

/** The players of a source's unmatched games, as the runner names them. */
export const unmatchedPlayers = (games: readonly { sourceId: string | null; status: string; whiteName: string | null; blackName: string | null }[], sourceId: string): ReadonlySet<string> =>
  new Set(games.filter((g) => g.sourceId === sourceId && g.status === "UNMATCHED").map((g) => playersKey(g.whiteName, g.blackName)));
