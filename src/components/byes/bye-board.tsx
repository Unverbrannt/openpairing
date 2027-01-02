"use client";

import { useTranslations } from "next-intl";
import { POINTS_TEXT } from "@/lib/byes/rules";
import type { ByeBoardEntry } from "@/lib/byes/store";
import { useByeActions } from "./use-bye-actions";

/** Every bye by player and round: confirm and remove. They are entered with the player (`PlayerByeEditor`). */
export function ByeBoard({ tournamentId, rounds, byes }: { tournamentId: string; rounds: number; byes: readonly ByeBoardEntry[] }) {
  const t = useTranslations("byes");
  const { busy, save, remove, dialog } = useByeActions(tournamentId);
  const numbers = Array.from({ length: rounds }, (_, i) => i + 1);
  return (
    <details id="byes" open={byes.some((e) => e.status === "PENDING") || undefined} style={{ border: "1px solid var(--bg-rule)", padding: "10px 14px" }}>
      <summary style={{ cursor: "pointer", fontSize: "0.8125rem", fontWeight: 600 }}>
        {t("title")} ({byes.filter((e) => e.status !== "REJECTED").length})
      </summary>
      <div style={{ border: "1px solid var(--bg-rule)", overflowX: "auto", marginTop: 10 }}>
        <table className="bg-table" data-testid="bye-board">
          <thead>
            <tr>
              <th scope="col">{t("player")}</th>
              {numbers.map((n) => <th key={n} scope="col" className="center">{n}</th>)}
            </tr>
          </thead>
          <tbody>
            {[...Map.groupBy(byes, (e) => e.playerId)].map(([id, own]) => (
              <tr key={id}>
                <th scope="row" style={{ textAlign: "start", fontWeight: 500, padding: "11px 14px", background: "var(--bg-surface)" }}>{own[0].name}</th>
                {numbers.map((n) => {
                  const e = own.find((x) => x.round === n);
                  return (
                    <td key={n} className="center" style={{ verticalAlign: "top" }}>
                      {e && (
                        <div style={{ display: "flex", flexDirection: "column", gap: 4, alignItems: "center" }}>
                          <span className={`bg-tag ${e.status === "APPROVED" ? "ok" : e.status === "PENDING" ? "warn" : "err"}`}>
                            {e.status === "REJECTED" ? t("status.REJECTED") : POINTS_TEXT[e.points]}
                          </span>
                          {e.status === "PENDING" && <small>{t("status.PENDING")}</small>}
                          {e.byPlayer && <small style={{ color: "var(--bg-muted)" }}>{t("byPlayer")}</small>}
                          {e.deviates && e.status !== "REJECTED" && <small style={{ color: "var(--bg-warn)" }}>{t("deviates")}</small>}
                          {e.status === "PENDING" && (
                            <button type="button" className="bg-btn ghost sm" disabled={busy} onClick={() => void save({ playerId: e.playerId, round: e.round, points: e.points })} aria-label={`${t("confirm")}: ${e.name}, ${t("round", { round: e.round })}`}>{t("confirm")}</button>
                          )}
                          {e.status !== "REJECTED" && (!e.paired || e.status === "PENDING") && (
                            <button type="button" className="bg-btn ghost sm" disabled={busy} onClick={() => void remove(e)} aria-label={`${t("remove")}: ${e.name}, ${t("round", { round: e.round })}`}>{t("remove")}</button>
                          )}
                        </div>
                      )}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {dialog}
    </details>
  );
}
