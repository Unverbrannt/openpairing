"use client";

import { useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { apiFetch } from "@/lib/client/api-fetch";
import type { ByePoints } from "@/lib/byes/rules";

export interface ByeDraft {
  playerId: string;
  round: number;
  points: ByePoints;
}
type Question = { kind: "decide"; opponent: string; free: string | null } | { kind: "scored" };

/** Entering and removing a bye as the arbiter; `dialog` asks what becomes of a game already paired. */
export function useByeActions(tournamentId: string, onDone?: () => void): { busy: boolean; save: (d: ByeDraft) => Promise<void>; remove: (d: Pick<ByeDraft, "playerId" | "round">) => Promise<void>; dialog: ReactNode } {
  const t = useTranslations("byes");
  const tc = useTranslations("common");
  const router = useRouter();
  const [question, setQuestion] = useState<Question | null>(null);
  const [asked, setAsked] = useState<{ draft: ByeDraft; confirmScored: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const done = () => {
    onDone?.();
    router.refresh();
  };

  async function save(d: ByeDraft, more: { decision?: string; confirmScored?: boolean } = {}) {
    setBusy(true);
    try {
      const res = await apiFetch<{ pending: boolean }, { error?: string; code?: string; opponent?: string; free?: string | null }>(`/api/tournaments/${tournamentId}/byes`, {
        method: "POST",
        body: { playerId: d.playerId, roundNumber: d.round, points: d.points, ...more },
        errorBody: "lenient",
      });
      if (!res.ok) {
        const code = res.body?.code;
        if (code === "BYE_DECISION" || code === "scored") {
          setAsked({ draft: d, confirmScored: more.confirmScored ?? false });
          setQuestion(code === "scored" ? { kind: "scored" } : { kind: "decide", opponent: res.body?.opponent ?? "", free: res.body?.free ?? null });
          return;
        }
        toast.error(res.error || tc("actionFailed"));
        return;
      }
      setQuestion(null);
      toast.success(t(res.data.pending ? "savedPending" : "saved"));
      done();
    } catch {
      toast.error(tc("actionFailed"));
    } finally {
      setBusy(false);
    }
  }

  async function remove(e: Pick<ByeDraft, "playerId" | "round">) {
    setBusy(true);
    try {
      const res = await apiFetch(`/api/tournaments/${tournamentId}/byes?playerId=${e.playerId}&roundNumber=${e.round}`, { method: "DELETE", errorBody: "lenient" });
      if (!res.ok) toast.error(res.error || tc("actionFailed"));
      else toast.success(t("removed"));
      done();
    } catch {
      toast.error(tc("actionFailed"));
    } finally {
      setBusy(false);
    }
  }

  const dialog = (
      <Dialog open={question !== null} onOpenChange={(open) => !open && !busy && setQuestion(null)}>
        <DialogContent data-testid="bye-decision">
          <DialogHeader>
            <DialogTitle>{t("decide.title")}</DialogTitle>
            <DialogDescription>{question?.kind === "decide" ? t("decide.intro", { opponent: question.opponent }) : t("decide.scored")}</DialogDescription>
          </DialogHeader>
          {question && asked && (
            <div className="flex flex-col gap-2">
              {question.kind === "scored" ? (
                <Button type="button" disabled={busy} onClick={() => void save(asked.draft, { confirmScored: true })}>{t("decide.scoredConfirm")}</Button>
              ) : (
                <>
                  {question.free && (
                    <Button type="button" variant="outline" disabled={busy} className="h-auto whitespace-normal py-2" onClick={() => void save(asked.draft, { decision: "pairWithFree", confirmScored: asked.confirmScored })}>
                      {t("decide.pairWithFree", { opponent: question.opponent, free: question.free })}
                    </Button>
                  )}
                  <Button type="button" variant="outline" disabled={busy} className="h-auto whitespace-normal py-2" onClick={() => void save(asked.draft, { decision: "opponentFree", confirmScored: asked.confirmScored })}>{t("decide.opponentFree", { opponent: question.opponent })}</Button>
                  <Button type="button" variant="outline" disabled={busy} className="h-auto whitespace-normal py-2" onClick={() => void save(asked.draft, { decision: "later", confirmScored: asked.confirmScored })}>{t("decide.later")}</Button>
                </>
              )}
              <Button type="button" variant="ghost" disabled={busy} onClick={() => setQuestion(null)}>{tc("cancel")}</Button>
            </div>
          )}
        </DialogContent>
      </Dialog>
  );
  return { busy, save: (d) => save(d), remove, dialog };
}
