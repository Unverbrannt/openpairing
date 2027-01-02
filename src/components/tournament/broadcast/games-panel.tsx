"use client";

// The games a broadcast has received: their state, the matching by hand, and
// the results they end with — entered only when the arbiter says so.

import { useState } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { Loader2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { linkOfRow, parseLinkId } from "@/lib/broadcast/linked";
import type { BoardPhase } from "@/lib/broadcast/phase";
import { apiFetch } from "@/lib/client/api-fetch";
import type { GameRow, MatchTarget } from "./broadcast-rows";
import { enterSuggestedResult } from "./folder-api";
import { useGameProblem } from "./use-game-problem";

export function GamesPanel({
  tournamentId,
  games,
  onMatch,
  onChanged,
}: {
  tournamentId: string;
  games: GameRow[] | null;
  onMatch: (game: GameRow) => void;
  onChanged: () => Promise<void>;
}) {
  const t = useTranslations("broadcast");
  const problem = useGameProblem();
  const [entering, setEntering] = useState<string | null>(null);

  const enterResult = async (game: GameRow) => {
    if (!game.entry) return;
    setEntering(game.id);
    try {
      const res = await enterSuggestedResult(tournamentId, game.roundNumber, game.entry);
      if (!res.ok) {
        toast.error(res.error ?? t("resultEnterFailed"));
        return;
      }
      toast.success(t("resultEntered"));
      await onChanged();
    } finally {
      setEntering(null);
    }
  };

  if (games === null) {
    return <p className="text-sm text-[color:var(--bg-muted)]">{t("loading")}</p>;
  }

  const live = games.filter((g) => g.phase === "live").length;
  // UNMATCHED first, then by round + venue board.
  const sorted = [...games].sort((a, b) => {
    const ua = a.status === "UNMATCHED" ? 0 : 1;
    const ub = b.status === "UNMATCHED" ? 0 : 1;
    if (ua !== ub) return ua - ub;
    if (a.roundNumber !== b.roundNumber) return a.roundNumber - b.roundNumber;
    return (a.venueBoard ?? 0) - (b.venueBoard ?? 0);
  });

  return (
    <section aria-labelledby="broadcast-games-heading" className="space-y-2">
      <h3 id="broadcast-games-heading" className="text-base font-semibold">
        {t("gamesHeading")}{" "}
        <span className="text-sm font-normal text-[color:var(--bg-muted)]">
          {t("boardsReported", { count: games.length, live })}
        </span>
      </h3>
      <p className="text-xs text-[color:var(--bg-muted)]">{t("onlyLivePublic")}</p>

      {games.length === 0 ? (
        <div className="bg-empty">
          <h3>{t("noGames")}</h3>
          <p>{t("noGamesHint")}</p>
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px] text-sm" data-testid="broadcast-games-table">
            <thead>
              <tr className="border-b text-left text-xs uppercase text-[color:var(--bg-muted)]">
                <th scope="col" className="py-2 pr-2">{t("colRound")}</th>
                <th scope="col" className="py-2 pr-2">{t("colBoard")}</th>
                <th scope="col" className="py-2 pr-2">{t("colGame")}</th>
                <th scope="col" className="py-2 pr-2">{t("colMoves")}</th>
                <th scope="col" className="py-2 pr-2">{t("colStatus")}</th>
                <th scope="col" className="py-2">{t("colActions")}</th>
              </tr>
            </thead>
            <tbody>
              {sorted.map((game) => (
                <tr key={game.id} className="border-b align-top">
                  <td className="py-2 pr-2">{game.roundNumber}</td>
                  <td className="py-2 pr-2">{game.venueBoard ?? "—"}</td>
                  <td className="py-2 pr-2">
                    {game.whiteName ?? "?"} – {game.blackName ?? "?"}
                    {game.resultTag && <span className="ml-1 font-medium">{game.resultTag}</span>}
                    {game.lastError && (
                      <p className="text-xs text-destructive">{problem(game.lastError)}</p>
                    )}
                    {game.coloursReversed && <p className="text-xs text-[color:var(--bg-muted)]">{t("coloursReversedNote")}</p>}
                    {game.resultTag && game.official && game.official !== game.resultTag && (
                      <p className="text-xs text-destructive">
                        {t("resultDiffers", { official: game.official === "other" ? "0-0" : game.official })}
                      </p>
                    )}
                  </td>
                  <td className="py-2 pr-2">{Math.ceil(game.moveCount / 2)}</td>
                  <td className="py-2 pr-2">
                    <GameStatusBadge phase={game.phase} />
                    {game.autoEnteredAt && <p className="text-xs text-[color:var(--bg-muted)]" title={t("autoEnteredHint")}>{t("autoEntered")}</p>}
                  </td>
                  <td className="py-2">
                    <div className="flex flex-wrap gap-1">
                      <Button variant="outline" size="sm" onClick={() => onMatch(game)}>
                        {game.status === "UNMATCHED" ? t("matchAction") : t("rematchAction")}
                      </Button>
                      {game.entry && (
                        <Button size="sm" disabled={entering !== null} onClick={() => void enterResult(game)}>
                          {t("enterResult", { result: game.resultTag ?? "" })}
                        </Button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

const PHASE_VARIANT: Record<BoardPhase, "default" | "secondary" | "destructive"> = {
  unmatched: "destructive",
  waiting: "secondary",
  off: "secondary",
  live: "default",
  interrupted: "destructive",
  finished: "secondary",
};

function GameStatusBadge({ phase }: { phase: BoardPhase }) {
  const t = useTranslations("broadcast");
  return <Badge variant={PHASE_VARIANT[phase]} data-phase={phase}>{t(`phase_${phase}`)}</Badge>;
}

// --- Manual match dialog -------------------------------------------------------

export function MatchDialog({
  base,
  game,
  targets,
  linkedTargetIds,
  onClose,
  onChanged,
}: {
  base: string;
  game: GameRow | null;
  targets: MatchTarget[];
  linkedTargetIds: Set<string>;
  onClose: () => void;
  onChanged: () => Promise<void>;
}) {
  const t = useTranslations("broadcast");
  const problem = useGameProblem();
  const currentLink = game ? linkOfRow(game) : null;
  const [selected, setSelected] = useState<string>(currentLink ?? "");
  const [saving, setSaving] = useState(false);

  // Preselect the game's current link whenever a different game is opened
  // (adjusting state during render instead of a prop-mirroring effect).
  const [prevGame, setPrevGame] = useState(game);
  if (game !== prevGame) {
    setPrevGame(game);
    setSelected(currentLink ?? "");
  }

  const available = targets.filter((tg) => tg.id === currentLink || !linkedTargetIds.has(tg.id));

  const submit = async (clear: boolean) => {
    if (!game) return;
    const target = clear ? null : targets.find((tg) => tg.id === selected) ?? null;
    if (!clear && !target) return;
    const link = target ? parseLinkId(target.id) : null;
    setSaving(true);
    try {
      const res = await apiFetch(`${base}/games/${game.id}/match`, {
        method: "POST",
        body: {
          pairingId: target?.kind === "pairing" ? link!.id : null,
          boardPairingId: target?.kind === "boardPairing" ? link!.id : null,
          ...(link && link.gameNo > 1 ? { gameNo: link.gameNo } : {}),
        },
        parse: "none",
        errorBody: "lenient",
      });
      if (!res.ok) {
        toast.error(res.error ?? t("matchFailed"));
        return;
      }
      toast.success(clear ? t("matchCleared") : t("matchSaved"));
      onClose();
      await onChanged();
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={game !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t("matchDialogTitle")}</DialogTitle>
          <DialogDescription>
            {game ? `${game.whiteName ?? "?"} – ${game.blackName ?? "?"}` : ""}
          </DialogDescription>
        </DialogHeader>
        {game?.lastError && <p className="text-sm">{problem(game.lastError)}</p>}
        {available.length === 0 ? (
          <p className="text-sm text-[color:var(--bg-muted)]">{t("matchNoTargets")}</p>
        ) : (
          <div className="space-y-1">
            <Label htmlFor="broadcast-match-target">{t("matchTarget")}</Label>
            <Select items={Object.fromEntries(available.map((a) => [a.id, a.label]))} value={selected} onValueChange={(v) => setSelected(v ?? "")}>
              <SelectTrigger id="broadcast-match-target">
                <SelectValue placeholder={t("matchTargetPlaceholder")} />
              </SelectTrigger>
              <SelectContent>
                {available.map((target) => (
                  <SelectItem key={target.id} value={target.id}>
                    {target.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        )}
        <div className="flex justify-end gap-2">
          {currentLink && (
            <Button variant="outline" disabled={saving} onClick={() => void submit(true)}>
              {t("matchClear")}
            </Button>
          )}
          <Button disabled={saving || !selected} onClick={() => void submit(false)}>
            {saving && <Loader2 aria-hidden className="h-4 w-4 animate-spin" />}
            {t("matchSave")}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
