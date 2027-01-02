"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { FileDown } from "lucide-react";
import { buttonVariants } from "@/components/ui/button-variants";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";

/** "Players for DGT LiveChess": says that the file is a list and not the draw before it is downloaded. */
export function LiveChessPlayersButton({ tournamentId, players }: { tournamentId: string; players: number }) {
  const t = useTranslations("pgnExport");
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className="bg-btn ghost sm print:hidden" onClick={() => setOpen(true)} data-testid="livechess-players-button">
        <FileDown size={14} aria-hidden="true" /> {t("playersButton")}
      </button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg" data-testid="livechess-players">
          <DialogHeader>
            <DialogTitle>{t("playersButton")}</DialogTitle>
            <DialogDescription>{t("playersIntro")}</DialogDescription>
          </DialogHeader>
          <p className="border-l-4 border-[color:var(--bg-live)] pl-3 text-sm font-semibold">{t("playersNotDraw")}</p>
          <p className="text-sm">{t("playersHow")}</p>
          {players < 2 ? (
            <p className="text-sm">{t("playersTooFew")}</p>
          ) : (
            <div className="flex justify-end">
              <a href={`/api/tournaments/${tournamentId}/export/livechess-players`} download className={buttonVariants({ variant: "default" })} data-testid="livechess-players-download">
                {t("playersDownload", { count: players })}
              </a>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
