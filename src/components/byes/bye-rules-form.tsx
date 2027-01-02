"use client";

import { useImperativeHandle, useRef, useState, type Ref } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { apiFetch } from "@/lib/client/api-fetch";
import { POINTS_TEXT, toByePoints, type ByeRules } from "@/lib/byes/rules";
import type { ByeChange } from "@/lib/byes/store";

const limit = (text: string) => (text.trim() === "" ? null : Math.min(50, Math.max(0, Math.round(Number(text)) || 0)));

export interface ByeRulesHandle {
  /** Saves what was changed; false = refused or cancelled. */
  save: () => Promise<boolean>;
}

/**
 * In which rounds byes may be asked for and what they are worth: a section of
 * the tournament settings, saved with them. Byes a change touches are shown first.
 */
export function ByeRulesSection({ ref, tournamentId, rules, cutoffHours, allocatedPoints }: { ref: Ref<ByeRulesHandle>; tournamentId: string; rules: ByeRules; cutoffHours: number; /** What the bye of an odd field is worth. */ allocatedPoints: number }) {
  const t = useTranslations("byes");
  const tc = useTranslations("common");
  const [draft, setDraft] = useState(rules);
  const [hours, setHours] = useState(String(cutoffHours));
  const [changes, setChanges] = useState<ByeChange[] | null>(null);
  const [applyToPaired, setApplyToPaired] = useState(false);
  const [busy, setBusy] = useState(false);
  const answer = useRef<((saved: boolean) => void) | null>(null);
  const cutoff = Math.min(1440, Math.max(0, Math.round(Number(hours)) || 0));

  async function send(more: { preview: true } | { applyToPaired: boolean }): Promise<ByeChange[] | null> {
    setBusy(true);
    try {
      const res = await apiFetch<{ changes: ByeChange[] }>(`/api/tournaments/${tournamentId}/byes`, { method: "PUT", body: { rules: draft, cutoffHours: cutoff, ...more }, errorBody: "lenient" });
      if (res.ok) return res.data.changes;
      toast.error(res.error || tc("actionFailed"));
    } catch {
      toast.error(tc("actionFailed"));
    } finally {
      setBusy(false);
    }
    return null;
  }

  async function save(): Promise<boolean> {
    if (cutoff === cutoffHours && JSON.stringify(draft) === JSON.stringify(rules)) return true;
    const touched = await send({ preview: true });
    if (!touched) return false;
    if (touched.length === 0) return (await send({ applyToPaired: false })) !== null;
    setApplyToPaired(false);
    setChanges(touched);
    return new Promise((resolve) => {
      answer.current = resolve;
    });
  }
  useImperativeHandle(ref, () => ({ save }));

  function close(saved: boolean) {
    setChanges(null);
    answer.current?.(saved);
    answer.current = null;
  }

  return (
    <section data-testid="bye-rules-form" style={{ display: "grid", gap: 14 }}>
      <h2 style={{ margin: 0 }}>{t("rulesTitle")}</h2>
      <p style={{ margin: 0, fontSize: "0.8125rem" }}>
        {t("intro")} {t("allocatedNote", { points: POINTS_TEXT[toByePoints(allocatedPoints)] })} {t("whereToEnter")}
      </p>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(150px, 1fr))", gap: 10 }}>
        {draft.rounds.map((points, i) => (
          <label key={i} className="bg-field">
            <span className="bg-label">{t("round", { round: i + 1 })}</span>
            <select
              className="bg-input"
              value={points === null ? "" : String(points)}
              onChange={(e) => setDraft({ ...draft, rounds: draft.rounds.map((p, at) => (at === i ? (e.target.value === "" ? null : toByePoints(Number(e.target.value))) : p)) })}
            >
              <option value="">{t("closed")}</option>
              {([0, 0.5, 1] as const).map((p) => (
                <option key={p} value={String(p)}>{t("worth", { points: POINTS_TEXT[p] })}</option>
              ))}
            </select>
          </label>
        ))}
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(190px, 1fr))", gap: 10 }}>
        <label className="bg-field">
          <span className="bg-label">{t("max")}</span>
          <input className="bg-input" type="number" min={0} max={50} placeholder={t("unlimited")} value={draft.max ?? ""} onChange={(e) => setDraft({ ...draft, max: limit(e.target.value) })} />
        </label>
        <label className="bg-field">
          <span className="bg-label">{t("maxScoring")}</span>
          <input className="bg-input" type="number" min={0} max={50} placeholder={t("unlimited")} value={draft.maxScoring ?? ""} onChange={(e) => setDraft({ ...draft, maxScoring: limit(e.target.value) })} />
        </label>
        <label className="bg-field">
          <span className="bg-label">{t("cutoff")}</span>
          <input className="bg-input" type="number" min={0} max={1440} value={hours} onChange={(e) => setHours(e.target.value)} />
        </label>
      </div>
      <label style={{ display: "flex", gap: 8, fontSize: "0.8125rem" }}>
        <input type="checkbox" checked={draft.approval} onChange={(e) => setDraft({ ...draft, approval: e.target.checked })} /> {t("approval")}
      </label>

      <Dialog open={changes !== null} onOpenChange={(open) => !open && !busy && close(false)}>
        <DialogContent data-testid="bye-changes">
          <DialogHeader>
            <DialogTitle>{t("affected")}</DialogTitle>
          </DialogHeader>
          <ul style={{ maxHeight: 260, overflowY: "auto", margin: 0, paddingInlineStart: 18, fontSize: "0.8125rem" }}>
            {(changes ?? []).map((c) => (
              <li key={c.id}>
                {t(c.closed ? "changeClosed" : "changeLine", { name: c.name, round: c.round, from: POINTS_TEXT[c.from], to: POINTS_TEXT[c.closed ? c.from : c.to] })}
                {c.paired && ` (${t("pairedHint")})`}
              </li>
            ))}
          </ul>
          {changes?.some((c) => c.paired && c.from !== c.to) && (
            <label style={{ display: "flex", gap: 8, fontSize: "0.8125rem" }}>
              <input type="checkbox" checked={applyToPaired} onChange={(e) => setApplyToPaired(e.target.checked)} /> {t("applyToPaired")}
            </label>
          )}
          <DialogFooter>
            <Button type="button" variant="outline" disabled={busy} onClick={() => close(false)}>{tc("cancel")}</Button>
            <Button type="button" disabled={busy} onClick={() => void send({ applyToPaired }).then((done) => done && close(true))}>{t("saveRules")}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  );
}
