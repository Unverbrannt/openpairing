/**
 * A bracket on the projector: the whole tree while its names can be read from
 * the hall; else without the rounds already over; else in parts that take
 * turns. Pure: a bracket and a screen in, drawings out.
 */
import { boxSize, fitTree, roundKeyOf, treeLayout, treeSections, type TreeLayout } from "@/lib/knockout/diagram-layout";
import { doubleTreeLayout, type DoubleTreeLayout } from "@/lib/knockout/double-elim-layout";
import type { BracketColumn, BracketSection, BracketView } from "@/lib/knockout/match-view";

/** The font size of a name in the tree (`.ko-tree-box`), in px. */
const NAME_PX = 13;
/** The smallest name, by the screen's height. A tree says more at a glance than a list: less than `MIN_FONT_SHARE`. */
export const MIN_NAME_SHARE = 0.018;
const MAX_SCALE = 4.5;

export interface BracketPage {
  layout: TreeLayout | DoubleTreeLayout;
  box: { width: number; height: number };
  scale: number;
  /** The part of a double elimination shown alone. */
  section: BracketSection["kind"] | null;
}

interface Screen {
  width: number;
  height: number;
}

type Draw = (available: number | null) => { layout: TreeLayout | DoubleTreeLayout; box: BracketPage["box"] };

/** As large as it fits; where the height decides, the boxes grow into the width left over. */
function fill(draw: Draw, { width, height }: Screen, section: BracketPage["section"]): BracketPage {
  const scaleOf = (l: TreeLayout) => Math.min(MAX_SCALE, width / Math.max(1, l.width), height / Math.max(1, l.height));
  const natural = draw(null);
  const wide = draw(Math.floor(width / scaleOf(natural.layout)));
  return { ...wide, scale: scaleOf(wide.layout), section };
}

function drawColumns(columns: readonly BracketColumn[], third: BracketColumn | null): Draw {
  const natural = boxSize(third ? [...columns, third] : columns);
  return (available) => {
    const { box, columnGap } = fitTree(columns.length, natural, available);
    return { layout: treeLayout(columns, { third, box, columnGap }), box };
  };
}

function drawDouble(bracket: BracketView, hidden: ReadonlySet<string>): Draw {
  const natural = boxSize(bracket.sections.flatMap((s) => s.columns));
  const strips = (kind: BracketSection["kind"]) => bracket.sections.find((s) => s.kind === kind)?.columns.filter((c) => !hidden.has(roundKeyOf(c))).length ?? 0;
  return (available) => {
    const { box, columnGap } = fitTree(Math.max(strips("WINNER"), strips("LOSER")) + strips("GRAND_FINAL"), natural, available);
    return { layout: doubleTreeLayout(bracket, { hidden, box, columnGap }), box };
  };
}

const over = (c: BracketColumn) => c.matches.length > 0 && c.matches.every((m) => m.status === "decided" || m.bye);

/** How many rounds at the start are over; the last round always stays. */
function roundsOver(columns: readonly BracketColumn[]): number {
  const open = columns.findIndex((c) => !over(c));
  return Math.max(0, Math.min(open === -1 ? columns.length : open, columns.length - 1));
}

/** The matches that lead to match `at` of the last of `columns`, as a tree of its own. */
export function branch(columns: readonly BracketColumn[], at: number): BracketColumn[] {
  const out: BracketColumn[] = [];
  let keep = [at];
  for (let c = columns.length - 1; c >= 0; c--) {
    const column = columns[c];
    const kept = keep;
    out.unshift({ ...column, matches: kept.map((i) => column.matches[i]), next: kept.map((i) => (c === columns.length - 1 ? null : keptIndex(out[0], columns[c + 1], column.next[i]))) });
    if (c > 0) keep = columns[c - 1].matches.flatMap((_, i) => (kept.includes(columns[c - 1].next[i] ?? -1) ? [i] : []));
  }
  return out;
}
const keptIndex = (kept: BracketColumn, all: BracketColumn, next: number | null) => {
  const i = next === null ? -1 : kept.matches.indexOf(all.matches[next]);
  return i === -1 ? null : i;
};

/** A section in the fewest parts that can be read: the branches of a round, then the rounds from there on. */
function sectionPages(columns: readonly BracketColumn[], third: BracketColumn | null, screen: Screen, min: number, section: BracketPage["section"]): BracketPage[] {
  const whole = fill(drawColumns(columns, third), screen, section);
  if (whole.scale >= min || columns.length < 2) return [whole];
  // Everything leads somewhere, else a part would lose a match (rounds made by hand).
  const joined = columns.every((c, i) => i === columns.length - 1 || c.next.every((n) => n !== null));
  if (!joined) return [whole];
  for (let k = columns.length - 2; k >= 0; k--) {
    const parts = columns[k].matches.map((_, at) => fill(drawColumns(branch(columns.slice(0, k + 1), at), null), screen, section));
    if (k > 0 && parts.some((p) => p.scale < min)) continue;
    // A round that cannot be read even one branch at a time stays as it is.
    if (k === 0) return [whole];
    return [...parts, ...sectionPages(columns.slice(k), third, screen, min, section)];
  }
  return [whole];
}

export function bracketPages(bracket: BracketView, screen: Screen): BracketPage[] {
  const min = (screen.height * MIN_NAME_SHARE) / NAME_PX;
  if (bracket.double) {
    const hidden = new Set<string>();
    const upTo = bracket.sections.filter((s) => s.kind === "WINNER" || s.kind === "LOSER").map((s) => s.columns.slice(0, roundsOver(s.columns)));
    for (let n = 0; ; n++) {
      const page = fill(drawDouble(bracket, hidden), screen, null);
      if (page.scale >= min) return [page];
      const next = upTo.flatMap((c) => (c[n] ? [roundKeyOf(c[n])] : []));
      if (next.length === 0) break;
      next.forEach((key) => hidden.add(key));
    }
    return bracket.sections.filter((s) => s.columns.length > 0).flatMap((s) => sectionPages(s.columns.slice(roundsOver(s.columns)), null, screen, min, s.kind));
  }
  return treeSections(bracket)
    .filter(({ section }) => section.columns.length > 0)
    .flatMap(({ section, third }) => {
      const { columns } = section;
      for (let n = 0; n <= roundsOver(columns); n++) {
        const page = fill(drawColumns(columns.slice(n), third), screen, null);
        if (page.scale >= min) return [page];
      }
      return sectionPages(columns.slice(roundsOver(columns)), third, screen, min, null);
    });
}
