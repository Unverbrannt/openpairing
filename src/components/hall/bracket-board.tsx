"use client";

// The bracket on the projector: the tree of the public page, as large as it
// fits, in the projector's colours; what is over or too small takes turns.

import { useMemo } from "react";
import { useTranslations } from "next-intl";
import { BracketHeadings, TreeCanvas, useBracketWords } from "@/components/knockout/bracket-diagram";
import type { ProjectorBrackets } from "@/lib/hall/load-projector-brackets";
import { bracketPages, type BracketPage } from "@/lib/hall/projector-bracket";
import type { BracketView } from "@/lib/knockout/match-view";
import { PageDots } from "./page-dots";
import { pj } from "./projector-design";
import { useFresh } from "./use-fresh";
import { useSize } from "./use-size";

/** The tree takes the app's colour names: here they are the projector's. */
const COLOURS = {
  "--bg-surface": pj.card,
  "--bg-ink": pj.color,
  "--bg-muted": pj.soft,
  "--bg-rule": pj.rule,
  "--bg-rule2": pj.rule,
  "--bg-bg": pj.background,
  "--bg-bg2": pj.band,
  "--bg-accent": pj.accent,
  "--bg-accent-lo": pj.band,
  "--bg-live": pj.live,
  "--bg-inv": pj.onAccent,
  "--bg-ko-loser": pj.live,
} as React.CSSProperties;

export function BracketBoard({ brackets, turn }: { brackets: ProjectorBrackets["brackets"]; turn: number }) {
  const tc = useTranslations("common");
  const { ref, size } = useSize<HTMLDivElement>();
  const grouped = brackets.some((b) => b.group !== null);
  const pages = useMemo(() => {
    if (!size) return [];
    const heading = grouped ? window.innerHeight * 0.05 : 0;
    return brackets.flatMap(({ group, bracket }) => bracketPages(bracket, { width: size.width, height: size.height - heading }).map((page) => ({ group, bracket, page })));
  }, [brackets, grouped, size]);
  const fresh = useFresh(
    useMemo(() => new Map(brackets.flatMap(({ group, bracket }) => bracket.sections.flatMap((s) => s.columns.flatMap((c) => c.matches.map((m) => [`${group ?? ""}${m.key}`, m.totalA === null ? null : `${m.totalA}:${m.totalB}:${m.winnerId}`] as const))))), [brackets]),
  );
  const at = pages.length > 0 ? turn % pages.length : 0;
  const shown = pages[at];
  return (
    <div ref={ref} style={{ position: "absolute", inset: 0, ...COLOURS }}>
      {shown && (
        <div key={at} className="projector-page projector-bracket" data-testid="projector-bracket" data-pages={pages.length} data-page={at + 1} data-scale={shown.page.scale.toFixed(2)} style={{ position: "absolute", inset: 0, display: "flex", flexDirection: "column" }}>
          {shown.group !== null && <h2 style={{ flex: "none", height: "5vh", fontSize: "3.4vh", lineHeight: "4.4vh", fontWeight: 700, color: pj.accent }}>{`${tc("group")} ${shown.group}`}</h2>}
          <div style={{ flex: 1, minHeight: 0, display: "flex", alignItems: "center", justifyContent: "center" }}>
            <Tree bracket={shown.bracket} page={shown.page} fresh={fresh} prefix={shown.group ?? ""} />
          </div>
        </div>
      )}
      <PageDots count={pages.length} page={at} />
    </div>
  );
}

function Tree({ bracket, page, fresh, prefix }: { bracket: BracketView; page: BracketPage; fresh: ReadonlySet<string>; prefix: string }) {
  const { layout, box, scale } = page;
  const words = useBracketWords(bracket);
  const own = useMemo(() => new Set([...fresh].filter((k) => k.startsWith(prefix)).map((k) => k.slice(prefix.length))), [fresh, prefix]);
  return (
    <div style={{ width: layout.width * scale, height: layout.height * scale, flex: "none" }}>
      <div style={{ width: layout.width, height: layout.height, transform: `scale(${scale})`, transformOrigin: "top left" }}>
        <TreeCanvas layout={layout} box={box} labelOf={words.labelOf} originText={words.originText} fresh={own}>
          {"headings" in layout && <BracketHeadings layout={layout} />}
        </TreeCanvas>
      </div>
    </div>
  );
}
