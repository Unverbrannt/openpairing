"use client";

import type { TournamentStats } from "@/lib/stats/tournament-load";
import { useStatText } from "./stat-text";

/** "The round in numbers": the newest round, the earlier ones to open. */
export function RoundNumbers({ rounds }: { rounds: TournamentStats["rounds"] }) {
  const { t } = useStatText();
  const [now, ...before] = rounds;
  if (!now) return null;
  return (
    <section className="stats-card wide" data-testid="round-numbers">
      <h4>{t("roundInNumbers", { round: now.round })}</h4>
      <Facts round={now} />
      {before.length > 0 && (
        <details className="text-sm">
          <summary style={{ cursor: "pointer" }}>{t("earlierRounds")}</summary>
          {before.map((r) => (
            <div key={r.round} style={{ marginTop: 10 }}>
              <strong>{t("roundNo", { round: r.round })}</strong>
              <Facts round={r} />
            </div>
          ))}
        </details>
      )}
    </section>
  );
}

function Facts({ round }: { round: TournamentStats["rounds"][number] }) {
  const { text, value } = useStatText();
  return (
    <dl>
      {round.lines.map((l, i) => (
        <div key={i}>
          <dt>{l.label && text(l.label)}</dt>
          <dd>{value(l.value)}</dd>
        </div>
      ))}
    </dl>
  );
}
