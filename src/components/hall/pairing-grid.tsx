"use client";

import { useByeLabel } from "@/components/byes/use-bye-label";
import { useMemo } from "react";
import { useTranslations } from "next-intl";
import { COLUMN_GAP_EM, fixedEm, MIN_FONT_SHARE, pagedLayout } from "@/lib/hall/projector-layout";
import type { ProjectorRow } from "@/lib/hall/projector-rows";
import { measure } from "./measure";
import { PageDots } from "./page-dots";
import { CUT, pj } from "./projector-design";
import { useFresh } from "./use-fresh";
import { useSize } from "./use-size";

const withNote = (row: { white: string; note?: string }) => (row.note ? `${row.white} ${row.note}` : row.white);

/** "1:0" → the winner's side; null = level or open. */
function winner(result: string | null): "white" | "black" | null {
  const [a, b] = (result ?? "").split(":").map((s) => (s === "+" ? 1 : s === "−" ? 0 : s === "½" ? 0.5 : Number(s.replace(",", "."))));
  return a > b ? "white" : b > a ? "black" : null;
}

/**
 * Pairings as large as they fit, in pages where they would be too small to
 * read from the hall. `places`: at most so many at a time; `turn` counts the
 * changes of page.
 */
export function PairingGrid({ rows, places, turn, team }: { rows: ProjectorRow[]; places?: number; turn: number; team: boolean }) {
  const tk = useTranslations("kiosk");
  const byeOf = useByeLabel(tk("bye"));
  const { ref, size } = useSize<HTMLDivElement>();
  const fresh = useFresh(useMemo(() => new Map(rows.map((r) => [r.id, r.kind === "pairing" ? r.result : null])), [rows]));
  const grid = useMemo(() => {
    if (!size || rows.length === 0) return null;
    const pairings = rows.filter((r) => r.kind === "pairing");
    // A score of several games ("1,5:0,5") needs more room than "1:0".
    const scores = team || pairings.some((r) => (r.result?.length ?? 0) > 3);
    const fixed = fixedEm(Math.max(0, ...pairings.map((r) => r.board)), scores);
    const names = measure(pairings.flatMap((r) => (r.black === null ? [r.white] : [withNote(r), r.black])));
    if (places === undefined) return { ...pagedLayout(rows, names, fixed, size.width, size.height, window.innerHeight * MIN_FONT_SHARE), fixed };
    // Below the boards the arbiter chose how many.
    const pages = Array.from({ length: Math.ceil(rows.length / places) }, (_, i) => rows.slice(i * places, (i + 1) * places));
    return { pages, layout: pagedLayout(pages[0], names, fixed, size.width, size.height, 0).layout, fixed };
  }, [rows, places, size, team]);
  const page = grid ? turn % grid.pages.length : 0;

  return (
    <div ref={ref} style={{ position: "absolute", inset: 0 }}>
      {grid && (
        <div
          key={page}
          className="projector-page"
          data-testid="projector-grid"
          data-columns={grid.layout.columns}
          data-font-size={grid.layout.fontSize}
          data-page={page + 1}
          data-pages={grid.pages.length}
          style={{
            position: "absolute",
            inset: 0,
            display: "grid",
            gridAutoFlow: "column",
            gridTemplateRows: `repeat(${grid.layout.rows}, minmax(0, 1fr))`,
            gridTemplateColumns: `repeat(${grid.layout.columns}, minmax(0, 1fr))`,
            columnGap: `${COLUMN_GAP_EM}em`,
            fontSize: grid.layout.fontSize,
            lineHeight: 1.25,
          }}
        >
          {grid.pages[page].map((r) => {
            if (r.kind === "group") {
              return (
                <div key={r.id} style={{ display: "flex", alignItems: "center", fontWeight: 700, background: pj.band, color: pj.accent, padding: "0 0.5em" }}>
                  <span style={CUT}>{r.name}</span>
                </div>
              );
            }
            const won = winner(r.result);
            const side = (who: "white" | "black"): React.CSSProperties => ({ ...CUT, fontWeight: won === who ? 750 : 500 });
            return (
              <div
                // A new result draws the row anew, so the highlight runs again.
                key={`${r.id}:${r.result ?? ""}`}
                className={fresh.has(r.id) ? "projector-fresh" : undefined}
                data-testid="projector-row"
                data-fresh={fresh.has(r.id) || undefined}
                style={{ display: "grid", gridTemplateColumns: `${grid.fixed.board}em minmax(0, 1fr) ${grid.fixed.result}em minmax(0, 1fr)`, alignItems: "center", borderBottom: `1px solid ${pj.rule}`, minHeight: 0 }}
              >
                <span style={{ fontWeight: 750, color: pj.accent, fontVariantNumeric: "tabular-nums" }}>{r.black === null ? "" : r.board}</span>
                <span style={side("white")}>
                  {r.white}
                  {r.note && <small style={{ fontSize: "0.7em", fontWeight: 400, color: pj.soft }}> {r.note}</small>}
                </span>
                <span style={{ textAlign: "center", fontWeight: 750, whiteSpace: "nowrap", fontVariantNumeric: "tabular-nums", color: r.result ? undefined : pj.soft }}>{r.black === null ? "" : (r.result ?? "–")}</span>
                <span style={r.black === null ? { ...CUT, fontStyle: "italic", color: pj.soft } : side("black")}>{r.black ?? (r.bye ? byeOf(r.bye) : tk("bye"))}</span>
              </div>
            );
          })}
        </div>
      )}
      <PageDots count={grid?.pages.length ?? 0} page={page} />
    </div>
  );
}
