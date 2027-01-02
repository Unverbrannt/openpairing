import {
  getDefaultColumns,
  isCustomizable,
  type LayoutColumn,
  type CustomizableReportType,
} from "./column-defaults";

export interface ReportLayoutConfig {
  id: string;
  name: string;
  reportType: string;
  isDefault: boolean;
  columns: LayoutColumn[];
  fontSize: number;
  fontFamily: string;
  linesPerPage: number;
}

export function getVisibleColumns(
  layout: LayoutColumn[] | null,
  reportType: string,
): LayoutColumn[] {
  if (!layout && isCustomizable(reportType)) {
    return getDefaultColumns(reportType).filter((c) => c.visible);
  }
  if (!layout) return [];
  return layout.filter((c) => c.visible);
}

/**
 * The visible columns of a start list (starting-rank / alphabetical). A saved
 * layout decides; without one, the defaults plus the optional columns the
 * data calls for (`playerListOptionalColumns`, the rule the Excel export
 * shares).
 */
export function getPlayerListVisibleColumns(
  layout: LayoutColumn[] | null,
  reportType: "starting-rank" | "alphabetical",
  optional: { ageClass: boolean; publicRemark: boolean } | undefined,
): LayoutColumn[] {
  if (layout) return getVisibleColumns(layout, reportType);
  return getDefaultColumns(reportType).filter(
    (c) =>
      c.visible ||
      (c.key === "ageClass" && !!optional?.ageClass) ||
      (c.key === "publicRemark" && !!optional?.publicRemark),
  );
}

export function getAllColumns(
  layout: LayoutColumn[] | null,
  reportType: string,
): LayoutColumn[] {
  if (!isCustomizable(reportType)) return [];
  const defaults = getDefaultColumns(reportType as CustomizableReportType);
  if (!layout) return defaults;

  const result = layout.map((c) => ({ ...c }));
  const existingKeys = new Set(result.map((c) => c.key));
  for (const def of defaults) {
    if (!existingKeys.has(def.key)) {
      result.push({ ...def, visible: false });
    }
  }
  return result;
}

export function parseLayoutColumns(columnsJson: unknown): LayoutColumn[] {
  if (!Array.isArray(columnsJson)) return [];
  // A stored entry that is not an object (null, a string) is skipped: a
  // damaged saved layout must not take the report page down.
  return columnsJson
    .filter((c): c is Record<string, unknown> => typeof c === "object" && c !== null)
    .map((c) => ({
    key: String(c.key ?? ""),
    label: String(c.label ?? ""),
    visible: Boolean(c.visible),
  }));
}

/** Column key → what its heading says before the list's name; an own heading of the director's stays. */
const RATING_COLUMNS: Record<string, { label: string; own: "used" | "fide"; prefix?: string }> = {
  rating: { label: "Rating", own: "used" },
  ratingInternational: { label: "Int. Rating", own: "fide" },
  whiteRating: { label: "W.Rtg", own: "fide", prefix: "W. " },
  blackRating: { label: "B.Rtg", own: "fide", prefix: "B. " },
};

/**
 * The visible columns with the rating headings named after the list they hold
 * ("FIDE Rapid"). `used` null: nobody is rated, the plain heading stays.
 */
export function nameRatingColumns(
  reportType: string,
  columns: LayoutColumn[] | null,
  names: { used: string | null; fide: string },
  optional?: { ageClass: boolean; publicRemark: boolean },
): LayoutColumn[] {
  const visible =
    reportType === "starting-rank" || reportType === "alphabetical"
      ? getPlayerListVisibleColumns(columns, reportType, optional)
      : getVisibleColumns(columns, reportType);
  return visible.map((c) => {
    const rule = RATING_COLUMNS[c.key];
    const name = rule && names[rule.own];
    return name && (c.label === rule.label || c.label === "Rating") ? { ...c, label: `${rule.prefix ?? ""}${name}`, visible: true } : { ...c, visible: true };
  });
}
