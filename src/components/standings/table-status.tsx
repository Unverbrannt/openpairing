import { useTranslations } from "next-intl";
import type { RankChanges } from "@/lib/standings/rank-changes";
import type { TableAt } from "@/lib/standings/table-state";

/** "Interim standings round 5, 12 of 20 games finished", else "Standings after round 5". */
export function TableStatus({ at }: { at: Pick<TableAt, "round" | "open"> }) {
  const t = useTranslations("standings");
  return (
    <p data-testid="table-status" data-open={at.open ? "" : undefined} aria-live="polite" style={{ margin: "0 0 12px", fontWeight: 600 }}>
      {at.open && <span aria-hidden="true" style={{ display: "inline-block", width: 8, height: 8, borderRadius: "50%", background: "var(--bg-live)", marginInlineEnd: 8 }} />}
      {at.open ? t("interim", { round: at.open.round, done: at.open.done, total: at.open.total }) : t("afterRound", { round: at.round })}
    </p>
  );
}

/** "▲ 3" beside a place: what has changed since the last finished round. */
export function RankChange({ changes, id }: { changes: RankChanges; id: string }) {
  const t = useTranslations("standings");
  const n = changes.get(id);
  if (!n) return null;
  const up = n > 0;
  const label = t(up ? "placesUp" : "placesDown", { count: Math.abs(n) });
  return (
    <span data-testid="rank-change" title={label} style={{ marginInlineStart: 6, fontSize: "0.75rem", fontWeight: 600, whiteSpace: "nowrap", color: up ? "var(--bg-ok)" : "var(--bg-err)" }}>
      <span aria-hidden="true">
        {up ? "▲" : "▼"} {Math.abs(n)}
      </span>
      <span className="sr-only">{label}</span>
    </span>
  );
}
