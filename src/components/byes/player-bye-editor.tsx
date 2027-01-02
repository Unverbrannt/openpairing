"use client";

import { useCallback, useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { apiFetch } from "@/lib/client/api-fetch";
import { POINTS_TEXT, toByePoints, type ByeRules } from "@/lib/byes/rules";
import type { ByeBoardEntry, ByeRoundInfo } from "@/lib/byes/store";
import { useByeActions } from "./use-bye-actions";

interface Loaded {
  rules: ByeRules;
  rounds: ByeRoundInfo[];
  byes: ByeBoardEntry[];
}

/** In "Edit player": the rounds the player sits out. Every change is saved at once. */
export function PlayerByeEditor({ tournamentId, playerId }: { tournamentId: string; playerId: string }) {
  const t = useTranslations("byes");
  const [data, setData] = useState<Loaded | null>(null);
  const load = useCallback(async () => {
    const res = await apiFetch<Loaded>(`/api/tournaments/${tournamentId}/byes`, { cache: "no-store", errorBody: "lenient" }).catch(() => null);
    return res?.ok ? res.data : null;
  }, [tournamentId]);
  useEffect(() => {
    let gone = false;
    void load().then((d) => !gone && setData(d));
    return () => {
      gone = true;
    };
  }, [load]);
  const { busy, save, remove, dialog } = useByeActions(tournamentId, () => void load().then((d) => d && setData(d)));
  if (!data) return null;
  return (
    <fieldset className="space-y-3" data-testid="player-bye-editor">
      <legend className="text-xs font-medium uppercase text-muted-foreground">{t("title")}</legend>
      <p className="text-xs text-muted-foreground">{t("playerHint")}</p>
      <ul className="m-0 list-none space-y-2 p-0">
        {data.rounds.map((r) => {
          const e = data.byes.find((x) => x.playerId === playerId && x.round === r.round);
          const bye = e && e.status !== "REJECTED" ? e : null;
          const notes = [
            r.points === null && t("closed"),
            e && e.status !== "APPROVED" && t(`status.${e.status}`),
            e?.byPlayer && t("byPlayer"),
            bye?.deviates && r.points !== null && t("deviates"),
            r.status !== "FUTURE" && r.status !== "PENDING" && t("pairedHint"),
          ].filter(Boolean);
          return (
            <li key={r.round} className="flex flex-wrap items-center gap-2 text-sm">
              <label htmlFor={`bye-${r.round}`} className="w-20 shrink-0">{t("round", { round: r.round })}</label>
              <select
                id={`bye-${r.round}`}
                className="bg-input"
                style={{ width: "auto" }}
                disabled={busy}
                value={bye ? String(bye.points) : ""}
                onChange={(ev) => void (ev.target.value === "" ? remove({ playerId, round: r.round }) : save({ playerId, round: r.round, points: toByePoints(Number(ev.target.value)) }))}
              >
                <option value="" disabled={bye?.paired && bye.status !== "PENDING"}>{t("plays")}</option>
                {([0, 0.5, 1] as const).map((p) => <option key={p} value={String(p)}>{t("label", { points: POINTS_TEXT[p] })}</option>)}
              </select>
              {bye?.status === "PENDING" && (
                <button type="button" className="bg-btn acc sm" disabled={busy} onClick={() => void save({ playerId, round: r.round, points: bye.points })}>{t("confirm")}</button>
              )}
              {notes.length > 0 && <small className="text-muted-foreground">{notes.join(" · ")}</small>}
            </li>
          );
        })}
      </ul>
      {dialog}
    </fieldset>
  );
}
