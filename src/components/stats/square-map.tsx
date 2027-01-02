"use client";

import { useStatText } from "./stat-text";

/** One colour, light to dark: how often a piece went to each square. */
export function SquareMap({ squares }: { squares: readonly number[] }) {
  const { t } = useStatText();
  const most = Math.max(1, ...squares);
  return (
    <svg viewBox="-0.6 0 8.6 8.6" role="img" aria-label={t("squareMap")} style={{ width: "100%", maxWidth: 260 }} data-testid="square-map">
      {squares.map((count, i) => {
        const [file, rank] = [i % 8, Math.floor(i / 8)];
        const share = count / most;
        return (
          <g key={i}>
            <rect x={file + 0.03} y={7 - rank + 0.03} width={0.94} height={0.94} fill="var(--bg-accent)" fillOpacity={0.06 + 0.94 * share} />
            <text x={file + 0.5} y={7 - rank + 0.62} fontSize={0.34} textAnchor="middle" fill={share > 0.5 ? "#fff" : "var(--bg-ink)"} style={{ fontVariantNumeric: "tabular-nums" }}>
              {count}
            </text>
            <title>{`${"abcdefgh"[file]}${rank + 1}: ${count}`}</title>
          </g>
        );
      })}
      {Array.from({ length: 8 }, (_, i) => (
        <g key={i} fontSize={0.34} fill="var(--bg-muted)" aria-hidden>
          <text x={-0.35} y={7 - i + 0.62} textAnchor="middle">{i + 1}</text>
          <text x={i + 0.5} y={8.42} textAnchor="middle">{"abcdefgh"[i]}</text>
        </g>
      ))}
    </svg>
  );
}
