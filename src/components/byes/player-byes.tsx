"use client";

import { useCallback, useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { CalendarOff } from "lucide-react";
import { toast } from "sonner";
import { useFormat } from "@/i18n/use-format";
import { apiFetch } from "@/lib/client/api-fetch";
import { POINTS_TEXT } from "@/lib/byes/rules";
import type { PlayerByeRound } from "@/lib/byes/store";

const TAG = { ACTIVE: "ok", PENDING: "warn", REJECTED: "err" } as const;

/** When the time to ask for a round ends. */
export function useByeDeadline(): (round: Pick<PlayerByeRound, "deadline">) => string {
  const t = useTranslations("byes");
  const format = useFormat();
  return (r) => (r.deadline ? t("until", { date: format.dateTime(new Date(r.deadline)) }) : t("untilPaired"));
}

/**
 * A player's byes, each round with its points and deadline: by the proven
 * portal address, the account, or the personal link (`token`).
 */
export function PlayerByes({ slugOrId, target, compact = false }: { slugOrId: string; target: { playerId: string } | { registrationId: string; token?: string }; compact?: boolean }) {
  const t = useTranslations("byes");
  const tc = useTranslations("common");
  const deadline = useByeDeadline();
  const [rounds, setRounds] = useState<PlayerByeRound[] | null>(null);
  const [busy, setBusy] = useState<number | null>(null);
  const query = new URLSearchParams(Object.entries(target).filter((e): e is [string, string] => typeof e[1] === "string")).toString();
  const url = `/api/public/tournaments/${slugOrId}/byes`;

  const load = useCallback(async () => {
    const res = await apiFetch<{ rounds: PlayerByeRound[] }>(`${url}?${query}`, { cache: "no-store", errorBody: "skip" }).catch(() => null);
    setRounds(res?.ok ? res.data.rounds : []);
  }, [url, query]);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the state is set once the answer is here
    void load();
  }, [load]);

  async function send(round: PlayerByeRound, method: "POST" | "DELETE") {
    setBusy(round.round);
    try {
      const res =
        method === "POST"
          ? await apiFetch<{ rounds: PlayerByeRound[] }>(url, { method, body: { ...target, roundNumber: round.round }, errorBody: "lenient" })
          : await apiFetch<{ rounds: PlayerByeRound[] }>(`${url}?${query}&roundNumber=${round.round}`, { method, errorBody: "lenient" });
      if (res.ok) return setRounds(res.data.rounds);
      toast.error(res.error || tc("actionFailed"));
      // The deadline went by, or the round was paired: show it as it is now.
      await load();
    } catch {
      toast.error(tc("actionFailed"));
    } finally {
      setBusy(null);
    }
  }

  // Played rounds only when a bye stands in them; nothing to choose and nothing chosen: no card.
  const shown = (rounds ?? []).filter((r) => r.bye || r.status === "FUTURE" || r.status === "PENDING");
  if (shown.every((r) => !r.bye && r.refusal === "notAllowed")) return null;
  return (
    <section className={compact ? undefined : "bg-form-card"} data-testid="player-byes">
      <h2 className={compact ? "bg-label" : undefined} style={{ display: "flex", alignItems: "center", gap: 8, margin: "0 0 8px" }}>
        <CalendarOff className="h-4 w-4" aria-hidden="true" />
        {t("title")}
      </h2>
      <ul style={{ listStyle: "none", padding: 0, margin: 0, fontSize: "0.8125rem" }}>
        {shown.map((r, i) => (
          <li key={r.round} data-testid={`bye-round-${r.round}`} style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 10, padding: "8px 0", borderBottom: i < shown.length - 1 ? "1px dotted var(--bg-rule)" : "none" }}>
            <strong>{t("round", { round: r.round })}</strong>
            <span style={{ flex: "1 1 160px", color: "var(--bg-muted)" }}>
              {r.bye
                ? t("label", { points: POINTS_TEXT[r.bye.points] })
                : r.refusal
                  ? t(`refusal.${r.refusal}`)
                  : `${t("worth", { points: POINTS_TEXT[r.points ?? 0] })} · ${deadline(r)}`}
            </span>
            {r.bye && <span className={`bg-tag ${TAG[r.bye.status]}`}>{t(`status.${r.bye.status}`)}</span>}
            {r.bye?.canCancel && (
              <button type="button" className="bg-btn ghost sm" disabled={busy !== null} onClick={() => void send(r, "DELETE")} aria-label={`${t("cancel")}: ${t("round", { round: r.round })}`}>
                {t("cancel")}
              </button>
            )}
            {!r.bye && !r.refusal && (
              <button type="button" className="bg-btn ghost sm" disabled={busy !== null} onClick={() => void send(r, "POST")} aria-label={`${t("request")}: ${t("round", { round: r.round })}`}>
                {t("request")}
              </button>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
