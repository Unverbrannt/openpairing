"use client";

// Setting up the broadcast of a local folder, or of a LiveChess on this
// computer: choose it, look at what was found and where it would go, then start.

import { useState, useSyncExternalStore } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { FolderOpen, Loader2, Play, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { batchesOf, emptyFolderState, scanFolder, sortedGames, textOf, type FileIssue, type FolderFile } from "@/lib/broadcast/folder-scan";
import { parseLiveChessAddress, withTournament } from "@/lib/broadcast/livechess/address";
import { asFolderFiles, LiveChessReader, platformLiveChess, type LiveChessRead } from "@/lib/broadcast/livechess/reader";
import type { PreviewGame } from "@/lib/broadcast/preview";
import { isPollSeconds } from "@/lib/validations/broadcast";
import { canReadFolders, listFolder, pickFolder, saveRecord, type FolderHandle } from "./folder-access";
import { createFolderSource, previewFolderGames } from "./folder-api";
import { FolderFilesInput } from "./folder-files-input";
import { BATCH_LENGTH } from "./folder-runner";
import { handOver } from "./use-folder-broadcast";
import { useGameProblem } from "./use-game-problem";

interface Found {
  live: (Pick<LiveChessRead, "tournaments" | "tournament"> & { url: string }) | null;
  folder: FolderHandle | null;
  files: FolderFile[];
  games: (PreviewGame & { key: string })[];
  issues: { file: string; issue: FileIssue }[];
  /** The settings the games were matched with. */
  settings: string;
}

const never = () => () => {};

export function FolderSetup({
  tournamentId,
  liveUrl = null,
  roundId,
  offset,
  pollSeconds,
  onCreated,
}: {
  tournamentId: string;
  /** The address of a LiveChess on this computer; null: a folder. */
  liveUrl?: string | null;
  roundId: string | null;
  offset: number;
  pollSeconds: number;
  onCreated: () => Promise<void>;
}) {
  const t = useTranslations("broadcastFolder");
  const tb = useTranslations("broadcast");
  const tc = useTranslations("common");
  const problem = useGameProblem();
  const supported = useSyncExternalStore(never, canReadFolders, () => true);
  const [busy, setBusy] = useState(false);
  const [found, setFound] = useState<Found | null>(null);

  const settings = `${roundId}|${offset}|${liveUrl ?? ""}`;
  const valid = Number.isInteger(offset) && isPollSeconds(pollSeconds);

  const during = async (work: () => Promise<void>) => {
    setBusy(true);
    try {
      await work();
    } catch {
      toast.error(t("readFailed"));
    } finally {
      setBusy(false);
    }
  };

  const look = async (folder: FolderHandle | null, files: FolderFile[], live: Found["live"] = null) => {
    const state = emptyFolderState();
    await scanFolder(state, files, Date.now(), live !== null);
    const games: Found["games"] = [];
    for (const batch of batchesOf(sortedGames(state), BATCH_LENGTH)) {
      const res = await previewFolderGames(tournamentId, { pgn: textOf(batch), roundId, offset });
      if (!res.ok) {
        toast.error(res.error ?? t("readFailed"));
        return;
      }
      games.push(...res.data.games.map((g, i) => ({ ...g, key: batch[i]?.key ?? String(i) })));
    }
    setFound({ live, folder, files, games, settings, issues: [...state.files].flatMap(([file, s]) => (s.issue ? [{ file, issue: s.issue }] : [])) });
  };

  /** The games LiveChess has now, of the tournament last chosen or of `url`. */
  const lookLive = (url: string) =>
    during(async () => {
      const reader = new LiveChessReader(parseLiveChessAddress(url)!, platformLiveChess);
      let read: LiveChessRead;
      try {
        read = await reader.read();
      } catch {
        setFound(null);
        toast.error(t("problem_liveChessGone"));
        return;
      } finally {
        reader.close();
      }
      await look(null, asFolderFiles(read.games), { url, tournaments: read.tournaments, tournament: read.tournament });
    });

  const choose = () =>
    during(async () => {
      const folder = await pickFolder();
      if (folder) await look(folder, await listFolder(folder));
    });

  const start = () =>
    during(async () => {
      if (!found) return;
      const res = await createFolderSource(tournamentId, { pollSeconds, roundId, offset, url: found.live?.url });
      if (!res.ok) {
        toast.error(res.error ?? tb("sourceCreateFailed"));
        return;
      }
      if (found.folder) await saveRecord({ sourceId: res.data.id, folder: found.folder, sent: {} });
      if (!found.live) handOver(res.data.id, { folder: found.folder, files: found.files });
      toast.success(tb("sourceCreated"));
      setFound(null);
      await onCreated();
    });

  const stale = found !== null && found.settings !== settings;
  const open = found?.games.filter((g) => g.pairing === null).length ?? 0;

  return (
    <div className="space-y-3" data-testid="broadcast-folder-setup">
      {!(liveUrl !== null && found) && <p className="text-xs text-[color:var(--bg-muted)]">{liveUrl !== null ? t("liveKeepOpen") : t("setupHint")}</p>}
      {liveUrl !== null ? (
        <Button type="button" variant="outline" disabled={busy || !valid} onClick={() => void lookLive(liveUrl)}>
          {busy ? <Loader2 aria-hidden className="h-4 w-4 animate-spin" /> : <Search aria-hidden className="h-4 w-4" />}
          {t("findGames")}
        </Button>
      ) : supported ? (
        <Button type="button" variant="outline" disabled={busy || !valid} onClick={() => void choose()}>
          {busy ? <Loader2 aria-hidden className="h-4 w-4 animate-spin" /> : <FolderOpen aria-hidden className="h-4 w-4" />}
          {found ? t("chooseOther") : t("chooseFolder")}
        </Button>
      ) : (
        <FolderFilesInput id="broadcast-folder-files" onFiles={(files) => void during(() => look(null, files))} />
      )}

      {found && (
        <div className="space-y-2">
          <h5 className="text-sm font-semibold">
            {found.folder && `${found.folder.name} · `}
            {found.live ? t("liveCount", { count: found.games.length }) : t("previewCount", { count: found.games.length, files: found.files.length })}
          </h5>
          {found.live && found.live.tournaments.length > 1 && (
            <div className="space-y-1">
              <Label htmlFor="broadcast-live-tournament">{t("liveTournament")}</Label>
              <Select
                items={Object.fromEntries(found.live.tournaments.map((x) => [x.uuid, x.name]))}
                value={found.live.tournament}
                onValueChange={(v) => v && liveUrl !== null && void lookLive(withTournament(liveUrl, v))}
              >
                <SelectTrigger id="broadcast-live-tournament">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {found.live.tournaments.map((x) => (
                    <SelectItem key={x.uuid} value={x.uuid}>
                      {x.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}
          {found.issues.map(({ file, issue }) => (
            <p key={file} className="text-xs text-destructive">
              {file}: {t(`issue_${issue}`)}
            </p>
          ))}
          {found.games.length === 0 ? (
            <p className="text-sm text-[color:var(--bg-muted)]">{found.live ? t("liveEmpty") : t("previewEmpty")}</p>
          ) : (
            <div className="max-h-96 overflow-auto">
              <table className="w-full min-w-[560px] text-sm" data-testid="broadcast-folder-preview">
                <thead>
                  <tr className="border-b text-left text-xs uppercase text-[color:var(--bg-muted)]">
                    <th scope="col" className="py-2 pr-2">{tb("colRound")}</th>
                    <th scope="col" className="py-2 pr-2">{tb("colBoard")}</th>
                    <th scope="col" className="py-2 pr-2">{tb("colGame")}</th>
                    <th scope="col" className="py-2 pr-2">{tb("colMoves")}</th>
                    <th scope="col" className="py-2">{tb("matchTarget")}</th>
                  </tr>
                </thead>
                <tbody>
                  {found.games.map((g) => (
                    <tr key={g.key} className="border-b align-top">
                      <td className="py-1.5 pr-2">{g.roundNumber}</td>
                      <td className="py-1.5 pr-2">{g.board ?? "—"}</td>
                      <td className="py-1.5 pr-2">
                        {g.white ?? "?"} – {g.black ?? "?"} {g.resultTag && <span className="font-medium">{g.resultTag}</span>}
                        {g.error && <p className="text-xs text-destructive">{problem(g.error)}</p>}
                      </td>
                      <td className="py-1.5 pr-2">{Math.ceil(g.moveCount / 2)}</td>
                      <td className="py-1.5">
                        {g.pairing ? (
                          `${g.pairing.board}${g.pairing.gameNo ? `.${g.pairing.gameNo}` : ""}: ${g.pairing.white} – ${g.pairing.black}`
                        ) : (
                          <span className="text-destructive">{g.reason ? problem(g.reason) : tb("gameStatus_UNMATCHED")}</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {open > 0 && <p className="text-sm">{t("previewOpen", { count: open })}</p>}
          {stale && <p role="status" className="text-sm">{t("previewStale")}</p>}
          <p className="text-sm">{found.live ? t("liveKeepOpen") : found.folder ? t("keepOpen") : t("byHandHint")}</p>
          <div className="flex flex-wrap gap-2">
            {stale ? (
              <Button
                type="button"
                disabled={busy || !valid}
                onClick={() => void (liveUrl !== null ? lookLive(liveUrl) : during(async () => look(found.folder, found.folder ? await listFolder(found.folder) : found.files)))}
              >
                {t("previewAgain")}
              </Button>
            ) : (
              <Button type="button" disabled={busy || !valid || (found.games.length === 0 && !found.folder && !found.live)} onClick={() => void start()}>
                {busy ? <Loader2 aria-hidden className="h-4 w-4 animate-spin" /> : <Play aria-hidden className="h-4 w-4" />}
                {t("start")}
              </Button>
            )}
            <Button type="button" variant="outline" disabled={busy} onClick={() => setFound(null)}>
              {tc("cancel")}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
