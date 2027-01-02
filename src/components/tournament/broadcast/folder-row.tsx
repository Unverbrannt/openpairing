"use client";

// The running broadcast of a local folder or of a LiveChess on this computer,
// under its source: what it is doing,
// when it last looked and sent, and the state of every board.

import { useMemo } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { FolderOpen, Play } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useFormat } from "@/i18n/use-format";
import type { GameRow, SourceRow } from "./broadcast-rows";
import { FolderFilesInput } from "./folder-files-input";
import { playersKey } from "./folder-runner";
import { unmatchedPlayers, useFolderBroadcast } from "./use-folder-broadcast";
import { useGameProblem } from "./use-game-problem";

export function FolderRow({
  tournamentId,
  source,
  games,
  onSent,
}: {
  tournamentId: string;
  source: SourceRow;
  games: GameRow[];
  onSent: () => Promise<void>;
}) {
  const t = useTranslations("broadcastFolder");
  const tb = useTranslations("broadcast");
  const format = useFormat();
  const problem = useGameProblem();
  const unmatched = useMemo(() => unmatchedPlayers(games, source.id), [games, source.id]);
  const { phase, view, folderName, allow, chooseFolder, chooseFiles } = useFolderBroadcast({ tournamentId, source, unmatched, onSent });
  const isLive = source.kind === "LIVECHESS";
  const onServer = new Map(games.filter((g) => g.sourceId === source.id).map((g) => [playersKey(g.whiteName, g.blackName), g]));
  const issueOf = new Map(view.issues.map((i) => [i.file, i.issue]));
  const filesWithoutGame = view.issues.filter((i) => !view.games.some((g) => g.file === i.file));
  const time = (at: number | null) => (at === null ? "—" : format.time(new Date(at)));
  const failed = () => toast.error(t("readFailed"));

  if (phase === "loading" || phase === "paused") return null;
  return (
    <div className="basis-full space-y-2 border-t pt-2" data-testid="broadcast-folder-row">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <Badge variant={view.problem ? "destructive" : phase === "running" ? "default" : "secondary"}>{t(`phase_${phase}`)}</Badge>
        {folderName && <span className="break-all">{folderName}</span>}
        {(phase === "running" || view.lastLook !== null) && (
          <span className="text-[color:var(--bg-muted)]">
            {t("lastLook", { time: time(view.lastLook) })} · {t("lastSent", { time: time(view.lastSent) })}
          </span>
        )}
      </div>

      {view.problem && view.problem !== "permission" && view.problem !== "paused" && (
        <p role="status" className="text-destructive">
          {isLive && view.problem === "folderGone" ? t("problem_liveChessGone") : t(`problem_${view.problem}`)} {view.message}
        </p>
      )}
      {phase === "running" && <p className="text-xs">{isLive ? t("liveKeepOpen") : t("keepOpen")}</p>}
      {phase === "needsPermission" && (
        <div className="space-y-2">
          <p>{t("needsPermissionHint", { name: folderName ?? "" })}</p>
          <div className="flex flex-wrap gap-2">
            <Button
              size="sm"
              onClick={() =>
                void allow()
                  .then((ok) => void (ok || toast.error(t("permissionRefused"))))
                  .catch(failed)
              }
            >
              <Play aria-hidden className="h-4 w-4" />
              {tb("resume")}
            </Button>
            <Button size="sm" variant="outline" onClick={() => void chooseFolder().catch(failed)}>
              <FolderOpen aria-hidden className="h-4 w-4" />
              {t("chooseOther")}
            </Button>
          </div>
        </div>
      )}
      {(phase === "needsFolder" || (!isLive && phase === "running" && view.problem === "folderGone")) && (
        <div className="space-y-2">
          {phase === "needsFolder" && <p>{t("needsFolderHint")}</p>}
          <Button size="sm" variant="outline" onClick={() => void chooseFolder().catch(failed)}>
            <FolderOpen aria-hidden className="h-4 w-4" />
            {t("chooseFolder")}
          </Button>
        </div>
      )}
      {phase === "byHand" && <FolderFilesInput id={`broadcast-files-${source.id}`} onFiles={chooseFiles} />}

      {filesWithoutGame.map(({ file, issue }) => (
        <p key={file} className="text-xs text-destructive">
          {file}: {t(`issue_${issue}`)}
        </p>
      ))}
      {view.games.length > 0 && (
        <div className="max-h-96 overflow-auto">
          <table className="w-full min-w-[560px]" data-testid="broadcast-folder-games">
            <thead>
              <tr className="border-b text-left text-xs uppercase text-[color:var(--bg-muted)]">
                <th scope="col" className="py-1 pr-2">{tb("colBoard")}</th>
                <th scope="col" className="py-1 pr-2">{tb("colGame")}</th>
                <th scope="col" className="py-1 pr-2">{tb("colMoves")}</th>
                <th scope="col" className="py-1 pr-2">{t("colChanged")}</th>
                <th scope="col" className="py-1">{tb("colStatus")}</th>
              </tr>
            </thead>
            <tbody>
              {view.games.map((g) => {
                const row = onServer.get(playersKey(g.game.whiteName, g.game.blackName));
                const issue = issueOf.get(g.file);
                const wrong = [issue && t(`issue_${issue}`), g.shorter && t("shorter"), row?.lastError ? problem(row.lastError) : g.game.error && problem(g.game.error)].filter(Boolean);
                return (
                  <tr key={g.key} className="border-b align-top">
                    <td className="py-1 pr-2">{g.game.venueBoard ?? "—"}</td>
                    <td className="py-1 pr-2">
                      {g.game.whiteName ?? "?"} – {g.game.blackName ?? "?"}
                    </td>
                    <td className="py-1 pr-2">{Math.ceil(g.game.moveCount / 2)}</td>
                    <td className="py-1 pr-2">{time(g.changedAt)}</td>
                    <td className="py-1">{wrong.length > 0 ? <span className="text-destructive">{wrong.join(" ")}</span> : row ? t("stateSent") : t("stateWaiting")}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
