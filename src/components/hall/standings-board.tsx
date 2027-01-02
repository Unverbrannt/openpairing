"use client";

// The standings on the projector: as large as they fit, in pages where the
// font would be too small for the hall. Each column has its own heading.

import { RatingMark } from "@/components/rating/rating-mark";
import { useMemo, useRef } from "react";
import { useLiveRows } from "@/components/standings/live-rows";
import { useTranslations } from "next-intl";
import { useFormat } from "@/i18n/use-format";
import { COLUMN_GAP_EM, MIN_FONT_SHARE, pagedTable } from "@/lib/hall/projector-layout";
import type { ProjectorStandings, StandingRow } from "@/lib/hall/projector-standings";
import { tiebreakAbbreviation } from "@/lib/tiebreak/label-key";
import { measure } from "./measure";
import { PageDots } from "./page-dots";
import { CUT, pj } from "./projector-design";
import { useFresh } from "./use-fresh";
import { useSize } from "./use-size";

const RANK_EM = 2.2;
/** Room for "▲ 12" beside the place. */
const CHANGE_EM = 2.2;
const RATING_EM = 4.6;
const VALUE_EM = 3.1;
const NUMBER: React.CSSProperties = { textAlign: "right", fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap" };

export function StandingsBoard({ standings, turn }: { standings: ProjectorStandings; turn: number }) {
  const t = useTranslations("kiosk");
  const tt = useTranslations("tiebreak");
  const tT = useTranslations("tournament");
  const format = useFormat();
  const { ref, size } = useSize<HTMLDivElement>();
  const list = useRef<HTMLDivElement>(null);
  useLiveRows(list);
  const { rows, columns } = standings;
  const fresh = useFresh(useMemo(() => new Map(rows.map((r) => [r.id, r.kind === "row" && r.values.length > 0 ? String(r.values[0]) : null])), [rows]));
  const rated = rows.some((r) => r.kind === "row" && r.rating !== null);
  const moved = rows.some((r) => r.kind === "row" && r.change);
  const rankEm = RANK_EM + (moved ? CHANGE_EM : 0);
  const grid = useMemo(() => {
    if (!size || rows.length === 0) return null;
    const names = measure(rows.flatMap((r) => (r.kind === "row" ? [r.name] : [])));
    return pagedTable(rows, names, rankEm + (rated ? RATING_EM : 0) + columns.length * VALUE_EM, size.width, size.height, window.innerHeight * MIN_FONT_SHARE);
  }, [rows, columns, rated, rankEm, size]);
  const page = grid ? turn % grid.pages.length : 0;
  const cells = `${rankEm}em minmax(0, 1fr)${rated ? ` ${RATING_EM}em` : ""}${columns.length > 0 ? ` repeat(${columns.length}, ${VALUE_EM}em)` : ""}`;
  const headOf = (c: ProjectorStandings["columns"][number]) => (c.kind === "tiebreak" ? tiebreakAbbreviation(c, (key) => tt(`abbreviations.${key}`)) : c.kind === "score" ? tt("abbreviations.POINTS") : t(c.kind));
  const value = (n: number, i: number) => (columns[i]?.kind === "tiebreak" && !Number.isInteger(n) ? format.tiebreak(n) : format.score(n));

  const line = (r: StandingRow) => {
    if (r.kind === "group") {
      return (
        <div key={r.id} style={{ display: "flex", alignItems: "center", fontWeight: 700, background: pj.band, color: pj.accent, padding: "0 0.5em" }}>
          <span style={CUT}>{r.name}</span>
        </div>
      );
    }
    const lead = r.rank <= 3;
    return (
      <div
        key={r.id}
        data-live-row={r.id}
        data-testid="projector-standing"
        data-fresh={fresh.has(r.id) || undefined}
        className={fresh.has(r.id) ? "projector-fresh" : undefined}
        style={{ display: "grid", gridTemplateColumns: cells, alignItems: "center", borderBottom: `1px solid ${pj.rule}`, minHeight: 0, color: r.withdrawn ? pj.soft : undefined }}
      >
        <span style={{ fontWeight: 750, color: pj.accent, fontVariantNumeric: "tabular-nums", borderInlineStart: r.zone ? `0.18em solid ${r.zone === "PROMOTION" ? pj.accent : pj.live}` : undefined, paddingInlineStart: r.zone ? "0.3em" : undefined, whiteSpace: "nowrap" }}>
          {r.rank}
          {r.change && (
            <span data-testid="rank-change" style={{ marginInlineStart: "0.45em", fontSize: "0.68em", fontWeight: 650, color: r.change > 0 ? pj.accent : pj.live }}>
              {r.change > 0 ? "▲" : "▼"} {Math.abs(r.change)}
            </span>
          )}
        </span>
        <span style={{ ...CUT, fontWeight: lead ? 700 : 500 }}>{r.name}</span>
        {rated && <span style={{ ...NUMBER, color: pj.soft }}>{r.rating}<RatingMark from={r.ratingMark} /></span>}
        {r.values.map((n, i) => (
          <span key={i} style={{ ...NUMBER, fontWeight: columns[i]?.kind === "tiebreak" ? 400 : 750, color: columns[i]?.kind === "tiebreak" ? pj.soft : undefined }}>
            {value(n, i)}
          </span>
        ))}
      </div>
    );
  };

  return (
    <div ref={ref} style={{ position: "absolute", inset: 0 }}>
      {grid && (
        <div
          key={page}
          ref={list}
          className="projector-page"
          data-testid="projector-standings"
          data-pages={grid.pages.length}
          data-page={page + 1}
          data-font-size={grid.layout.fontSize}
          style={{ position: "absolute", inset: 0, display: "grid", gridTemplateColumns: `repeat(${grid.layout.columns}, minmax(0, 1fr))`, columnGap: `${COLUMN_GAP_EM}em`, fontSize: grid.layout.fontSize, lineHeight: 1.25 }}
        >
          {Array.from({ length: grid.layout.columns }, (_, c) => grid.pages[page].slice(c * grid.layout.rows, (c + 1) * grid.layout.rows)).map(
            (part, c) =>
              part.length > 0 && (
                <div key={c} style={{ display: "grid", gridTemplateRows: `repeat(${grid.layout.rows + 1}, minmax(0, 1fr))`, minWidth: 0 }}>
                  <div aria-hidden={c > 0 || undefined} style={{ display: "grid", gridTemplateColumns: cells, alignItems: "end", paddingBottom: "0.25em", borderBottom: `2px solid ${pj.rule}`, color: pj.soft, fontWeight: 650 }}>
                    <span style={{ fontSize: "0.72em" }}>#</span>
                    <span style={{ ...CUT, fontSize: "0.72em" }}>{t("name")}</span>
                    {rated && <span style={{ ...NUMBER, fontSize: "0.72em" }}>{tT(standings.average ? "avgRatingHeaderShortFide" : "ratingHeaderFide", { fideType: standings.ratingHead ?? "NONE" })}</span>}
                    {columns.map((h, i) => (
                      <span key={i} style={{ ...NUMBER, ...CUT, fontSize: "0.72em", paddingInlineStart: "0.4em" }}>
                        {headOf(h)}
                      </span>
                    ))}
                  </div>
                  {part.map(line)}
                </div>
              ),
          )}
        </div>
      )}
      <PageDots count={grid?.pages.length ?? 0} page={page} />
    </div>
  );
}
