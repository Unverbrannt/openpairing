/**
 * The projector view's grid (docs/plans/hall-print-and-projector.md): the
 * number of columns that allows the largest font with every row on one
 * screen. Pure; lengths in px, widths of a row's parts in em.
 */
export interface ProjectorLayout {
  columns: number;
  rows: number;
  fontSize: number;
}

export const ROW_EM = 1.6;
export const COLUMN_GAP_EM = 1.4;
/** The bounds a name's share stays in, and the air behind a name. */
const NAME_MIN_EM = 4;
const NAME_MAX_EM = 11;
const NAME_GAP_EM = 0.4;

/** The widths of a row's board number and result: "1:0", or a score such as "1,5:0,5". */
export function fixedEm(maxBoard: number, scores: boolean): { board: number; result: number } {
  return { board: maxBoard > 99 ? 2.3 : 1.7, result: scores ? 3.9 : 2.7 };
}

/** The room per name from the names' own widths: most in full, a few much longer ones cut. */
export function nameEm(widths: readonly number[]): number {
  if (widths.length === 0) return NAME_MIN_EM;
  const sorted = [...widths].sort((a, b) => a - b);
  const typical = sorted[Math.floor((sorted.length - 1) * 0.9)];
  const room = Math.max(...sorted.filter((w) => w <= typical * 1.15));
  return Math.min(NAME_MAX_EM, Math.max(NAME_MIN_EM, room + NAME_GAP_EM));
}

export function projectorLayout(count: number, nameWidths: readonly number[], fixed: { board: number; result: number }, width: number, height: number): ProjectorLayout {
  const row = fixed.board + fixed.result + 2 * nameEm(nameWidths);
  let best: ProjectorLayout = { columns: 1, rows: Math.max(1, count), fontSize: 0 };
  for (let columns = 1; columns <= Math.max(1, count); columns++) {
    const rows = Math.max(1, Math.ceil(count / columns));
    const byHeight = height / rows / ROW_EM;
    const byWidth = width / (columns * row + (columns - 1) * COLUMN_GAP_EM);
    const fontSize = Math.floor(Math.min(byHeight, byWidth) * 10) / 10;
    if (fontSize > best.fontSize) best = { columns, rows, fontSize };
    if (byWidth < best.fontSize) break;
  }
  return best;
}

/** The smallest font a hall can read, by the screen's height: more rows than fit at this size take turns. */
export const MIN_FONT_SHARE = 0.024;

/**
 * The list in pages of at most `places` rows. A group's heading stands again
 * on the page its pairings go on to, and never alone at the end of one.
 */
export function rowPages<R extends { kind: string }>(rows: readonly R[], places: number): R[][] {
  if (rows.length <= places || places < 2) return places < 2 && rows.length > 1 ? rows.filter((r) => r.kind !== "group").map((r) => [r]) : [[...rows]];
  const pages: R[][] = [];
  let heading: R | null = null;
  let page: R[] = [];
  for (const row of rows) {
    if (row.kind === "group") {
      heading = row;
      if (page.length >= places - 1) {
        pages.push(page);
        page = [];
      }
    } else if (page.length >= places) {
      pages.push(page);
      page = heading ? [heading] : [];
    }
    page.push(row);
  }
  return [...pages, page];
}

/**
 * A table with a heading above each of its columns, in as many pages as it
 * takes for a font of at least `minFont`. `fixed`: the width of a row without
 * its name.
 */
export function pagedTable<R extends { kind: string }>(rows: readonly R[], nameWidths: readonly number[], fixed: number, width: number, height: number, minFont: number): { pages: R[][]; layout: ProjectorLayout } {
  const row = fixed + nameEm(nameWidths);
  const grouped = rows.some((r) => r.kind === "group");
  for (let count = 1; ; count++) {
    const places = Math.max(1, Math.ceil(rows.length / count) + (count > 1 && grouped ? 1 : 0));
    const pages = rowPages(rows, places);
    const layout = tableLayout(Math.max(...pages.map((p) => p.length)), row, width, height);
    if (layout.fontSize >= minFont || places <= 2) return { pages, layout };
  }
}

/** A short table stays in proportion. */
const MAX_FONT_SHARE = 0.055;

function tableLayout(count: number, rowEm: number, width: number, height: number): ProjectorLayout {
  let best: ProjectorLayout = { columns: 1, rows: Math.max(1, count), fontSize: 0 };
  for (let columns = 1; columns <= Math.max(1, count); columns++) {
    const rows = Math.max(1, Math.ceil(count / columns));
    const byWidth = width / (columns * rowEm + (columns - 1) * COLUMN_GAP_EM);
    const fontSize = Math.floor(Math.min(height / (rows + 1) / ROW_EM, byWidth, height * MAX_FONT_SHARE) * 10) / 10;
    if (fontSize > best.fontSize) best = { columns, rows, fontSize };
    if (byWidth < best.fontSize) break;
  }
  // Few rows: no taller than they need.
  return { ...best, rows: Math.max(best.rows, best.columns === 1 ? Math.floor(height / (best.fontSize * ROW_EM * 1.35)) - 1 : 0) };
}

/** The layout of a list, in as many pages as it takes for a font of at least `minFont`. */
export function pagedLayout<R extends { kind: string }>(rows: readonly R[], nameWidths: readonly number[], fixed: { board: number; result: number }, width: number, height: number, minFont: number): { pages: R[][]; layout: ProjectorLayout } {
  const grouped = rows.some((r) => r.kind === "group");
  for (let count = 1; ; count++) {
    const places = Math.max(1, Math.ceil(rows.length / count) + (count > 1 && grouped ? 1 : 0));
    const pages = rowPages(rows, places);
    const layout = projectorLayout(Math.max(...pages.map((p) => p.length)), nameWidths, fixed, width, height);
    if (layout.fontSize >= minFont || places <= 2) return { pages, layout };
  }
}
