"use client";

import { useTranslations } from "next-intl";
import { POINTS_TEXT, type ByeRules } from "@/lib/byes/rules";
import type { PlayerByeRound } from "@/lib/byes/store";
import { useByeDeadline } from "./player-byes";

export interface ByeOffer {
  rounds: PlayerByeRound[];
  rules: ByeRules;
}

/** The rounds a new entrant sits out, chosen with the registration. */
export function ByeChoice({ offer, value, onChange }: { offer: ByeOffer; value: readonly number[]; onChange: (rounds: number[]) => void }) {
  const t = useTranslations("byes");
  const deadline = useByeDeadline();
  const { max, maxScoring, approval } = offer.rules;
  return (
    <details data-testid="bye-choice" open={value.length > 0 || undefined} style={{ border: "1px solid var(--bg-rule)", padding: "10px 14px" }}>
      <summary style={{ cursor: "pointer", fontSize: "0.8125rem", fontWeight: 600 }}>{t("registration")}</summary>
      <div style={{ display: "flex", flexDirection: "column", gap: 8, marginTop: 10, fontSize: "0.8125rem" }}>
        {offer.rounds.map((r) => {
          const chosen = value.includes(r.round);
          const refusal = r.refusal ?? (!chosen && max !== null && value.length >= max ? ("max" as const) : null);
          return (
            <label key={r.round} style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "baseline", opacity: refusal ? 0.75 : 1 }}>
              <input type="checkbox" checked={chosen} disabled={refusal !== null} onChange={() => onChange(chosen ? value.filter((n) => n !== r.round) : [...value, r.round].sort((a, b) => a - b))} />
              <span style={{ fontWeight: 500 }}>{t("round", { round: r.round })}</span>
              <span style={{ color: "var(--bg-muted)" }}>{refusal ? t(`refusal.${refusal}`) : `${t("worth", { points: POINTS_TEXT[r.points ?? 0] })} · ${deadline(r)}`}</span>
            </label>
          );
        })}
        {(maxScoring !== null || approval) && (
          <small style={{ color: "var(--bg-muted)" }}>
            {maxScoring !== null && t("ruleScoring", { max: maxScoring })} {approval && t("ruleApproval")}
          </small>
        )}
      </div>
    </details>
  );
}
