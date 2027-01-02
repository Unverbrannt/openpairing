"use client";

import { useStatText } from "./stat-text";

/** Fixed order; told apart by the names at the ends and the legend too. */
const COLOURS = ["#257de0", "#f47230", "#00b894", "#f2a600", "#ee7fac"];
const [W, H, LEFT, RIGHT, TOP, BOTTOM] = [760, 260, 34, 160, 14, 26];

/** The place of the leading group after every round, first place at the top. */
export function PlaceChart({ series, rounds }: { series: readonly { name: string; values: readonly (number | null)[] }[]; rounds?: readonly number[] }) {
  const { t } = useStatText();
  const count = Math.max(...series.map((s) => s.values.length));
  const last = Math.max(2, ...series.flatMap((s) => s.values.map((v) => v ?? 0)));
  const x = (i: number) => LEFT + (count < 2 ? 0 : (i * (W - LEFT - RIGHT)) / (count - 1));
  const y = (rank: number) => TOP + ((rank - 1) * (H - TOP - BOTTOM)) / (last - 1);
  const label = (i: number) => rounds?.[i] ?? i + 1;
  // The names at the right end, one below the other where places lie close together.
  const names = new Map<number, number>();
  let below = -Infinity;
  for (const e of series.map((s, n) => ({ n, at: s.values.at(-1) })).filter((e) => e.at != null).sort((a, b) => a.at! - b.at!)) {
    below = Math.max(y(e.at!) + 4, below + 14);
    names.set(e.n, below);
  }
  return (
    <figure style={{ margin: 0 }} data-testid="place-chart">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={t("name.progress")} style={{ width: "100%", height: "auto" }}>
        {[1, Math.ceil(last / 2), last].filter((v, i, all) => all.indexOf(v) === i).map((rank) => (
          <g key={rank}>
            <line x1={LEFT} x2={W - RIGHT} y1={y(rank)} y2={y(rank)} stroke="var(--bg-rule)" strokeWidth={1} />
            <text x={LEFT - 10} y={y(rank) + 4} fontSize={12} textAnchor="end" fill="var(--bg-muted)">{rank}</text>
          </g>
        ))}
        {Array.from({ length: count }, (_, i) => (
          <text key={i} x={x(i)} y={H - 6} fontSize={12} textAnchor="middle" fill="var(--bg-muted)">{label(i)}</text>
        ))}
        {series.map((s, n) => {
          const points = s.values.flatMap((v, i) => (v === null ? [] : [{ i, v }]));
          return (
            <g key={s.name + n}>
              <polyline points={points.map((p) => `${x(p.i)},${y(p.v)}`).join(" ")} fill="none" stroke={COLOURS[n % COLOURS.length]} strokeWidth={2} strokeLinejoin="round" />
              {points.map((p) => (
                <g key={p.i}>
                  <circle cx={x(p.i)} cy={y(p.v)} r={4} fill={COLOURS[n % COLOURS.length]} stroke="var(--bg-surface)" strokeWidth={2} />
                  <circle cx={x(p.i)} cy={y(p.v)} r={12} fill="transparent">
                    <title>{t("placeAfter", { name: s.name, round: label(p.i), place: p.v })}</title>
                  </circle>
                </g>
              ))}
              {names.has(n) && (
                <text x={W - RIGHT + 12} y={names.get(n)} fontSize={12} fill="var(--bg-ink)">
                  {s.values.at(-1)}. {s.name.length > 20 ? `${s.name.slice(0, 19)}…` : s.name}
                </text>
              )}
            </g>
          );
        })}
      </svg>
      <figcaption className="flex flex-wrap gap-x-4 gap-y-1 text-xs">
        {series.map((s, n) => (
          <span key={s.name + n} className="inline-flex items-center gap-1.5">
            <span aria-hidden style={{ width: 12, height: 3, background: COLOURS[n % COLOURS.length] }} />
            {s.name}: <span className="num">{s.values.map((v) => v ?? "–").join(" · ")}</span>
          </span>
        ))}
      </figcaption>
    </figure>
  );
}
