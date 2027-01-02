"use client";

// "The round in numbers" on the projector: few lines, as large as the hall needs.

import { useStatText } from "@/components/stats/stat-text";
import type { TournamentStats } from "@/lib/stats/tournament-load";
import { pj } from "./projector-design";

export type RoundFacts = TournamentStats["rounds"][number];

export function RoundBoard({ round }: { round: RoundFacts }) {
  const { text, value } = useStatText();
  return (
    <dl data-testid="projector-round" style={{ position: "absolute", inset: 0, margin: 0, display: "grid", gridTemplateRows: `repeat(${round.lines.length}, minmax(0, 1fr))`, gap: "1.6vh" }}>
      {round.lines.map((line, i) => {
        const shown = value(line.value);
        return (
          <div key={i} style={{ background: pj.card, borderRadius: 14, border: `1px solid ${pj.rule}`, padding: "1vh 2vw", display: "flex", alignItems: "center", justifyContent: "space-between", gap: "3vw", minHeight: 0 }}>
            <dt style={{ fontSize: "3.2vh", color: pj.soft }}>{line.label && text(line.label)}</dt>
            <dd style={{ margin: 0, fontSize: shown.length > 24 ? "3.6vh" : "6vh", fontWeight: 750, textAlign: "end", lineHeight: 1.15, fontVariantNumeric: "tabular-nums" }}>{shown}</dd>
          </div>
        );
      })}
    </dl>
  );
}
