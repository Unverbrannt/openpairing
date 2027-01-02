"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { FileDown } from "lucide-react";
import { Button } from "@/components/ui/button";
import { buttonVariants } from "@/components/ui/button-variants";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { roundOnShow } from "@/components/pairing/shown-round";
import { checkPgnExport, pgnExportUrl, type PgnExportCheck } from "./pgn-export-api";

/** "Export as PGN": the round on show (or another one), or some of its boards, as one file or one per game. */
export function PgnExportButton({ tournamentId }: { tournamentId: string }) {
  const t = useTranslations("pgnExport");
  const tb = useTranslations("broadcast");
  const [loading, setLoading] = useState(false);
  const [open, setOpen] = useState(false);
  const [check, setCheck] = useState<PgnExportCheck | null>(null);
  /** Boards taken out; a new round starts with all of them. */
  const [without, setWithout] = useState<ReadonlySet<number>>(new Set());
  const [files, setFiles] = useState<"one" | "zip">("one");

  const load = async (round?: number) => {
    setLoading(true);
    try {
      const res = await checkPgnExport(tournamentId, round);
      if (!res.ok) {
        toast.error(res.error || t("failed"));
        return;
      }
      setCheck(res.data);
      setWithout(new Set());
      setOpen(true);
    } catch {
      toast.error(t("failed"));
    } finally {
      setLoading(false);
    }
  };

  const boards = [...new Set(check?.games.map((g) => g.board))];
  const chosen = boards.filter((b) => !without.has(b));
  const toggle = (board: number) => {
    const next = new Set(without);
    if (!next.delete(board)) next.add(board);
    setWithout(next);
  };
  const field = "h-9 rounded-md border bg-transparent px-2 text-sm";

  return (
    <>
      <button type="button" className="bg-btn ghost sm print:hidden" disabled={loading} aria-busy={loading} onClick={() => void load(roundOnShow(tournamentId))} data-testid="pgn-export-button">
        <FileDown size={14} aria-hidden="true" /> {t("button")}
      </button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg" data-testid="pgn-export">
          <DialogHeader>
            <DialogTitle>{t("button")}</DialogTitle>
            <DialogDescription>{t("intro")}</DialogDescription>
          </DialogHeader>
          {check?.round == null ? (
            <p className="text-sm">{t("noGames")}</p>
          ) : (
            <div className="min-w-0 space-y-4 text-sm">
              <div className="flex flex-wrap gap-4">
                <label className="flex items-center gap-2">
                  {tb("colRound")}
                  <select className={field} value={check.round} disabled={loading} onChange={(e) => void load(Number(e.target.value))}>
                    {check.rounds.map((r) => (
                      <option key={r} value={r}>
                        {r}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="flex items-center gap-2">
                  {t("files")}
                  <select className={field} value={files} onChange={(e) => setFiles(e.target.value as "one" | "zip")}>
                    <option value="one">{t("oneFile")}</option>
                    <option value="zip">{t("zipFile")}</option>
                  </select>
                </label>
              </div>
              {boards.length === 0 ? (
                <p>{t("noGames")}</p>
              ) : (
                <fieldset>
                  <legend className="flex w-full flex-wrap items-center justify-between gap-2 pb-1">
                    <span>{t("boards", { count: chosen.length, total: boards.length })}</span>
                    <Button type="button" size="sm" variant="outline" onClick={() => setWithout(chosen.length > 0 ? new Set(boards) : new Set())}>
                      {chosen.length > 0 ? t("none") : t("all")}
                    </Button>
                  </legend>
                  <ul className="max-h-72 space-y-1 overflow-y-auto rounded-md border p-2">
                    {boards.map((board) => (
                      <li key={board}>
                        <label className="flex items-start gap-2">
                          <input type="checkbox" className="mt-1" checked={!without.has(board)} onChange={() => toggle(board)} />
                          <span className="min-w-0 break-words">
                            {check.games
                              .filter((g) => g.board === board)
                              .map((g) => (
                                <span key={`${g.gameNo}-${g.white}`} className="block">
                                  {g.board}
                                  {g.gameNo === null ? "" : `.${g.gameNo}`}: {g.white} – {g.black} {g.result ?? ""}
                                  {g.hasMoves && <small className="text-muted-foreground"> · {t("withMoves")}</small>}
                                </span>
                              ))}
                          </span>
                        </label>
                      </li>
                    ))}
                  </ul>
                </fieldset>
              )}
              <div className="flex justify-end">
                {chosen.length > 0 && !loading ? (
                  <a
                    href={pgnExportUrl(tournamentId, { round: check.round, boards: chosen.length === boards.length ? null : chosen, files })}
                    download
                    className={buttonVariants({ variant: "default" })}
                    data-testid="pgn-export-download"
                  >
                    {t("download")}
                  </a>
                ) : (
                  <Button disabled>{t("download")}</Button>
                )}
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
