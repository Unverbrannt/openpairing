/**
 * The look all projector views share (docs/plans/broadcast-delay-results-projector.md):
 * the app's colours with enough contrast for a bright hall, light and dark.
 * The moving parts are the `.projector-…` rules of globals.css.
 */
export const PROJECTOR_FONT = "var(--bg-sans)";
export const CUT: React.CSSProperties = { overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", minWidth: 0 };

export const PROJECTOR_THEMES = {
  light: { background: "#f5f1e6", card: "#fffdf7", color: "#1c1c1a", soft: "#55524a", rule: "#cdc6b3", band: "#e4decf", accent: "#2e5a3a", onAccent: "#ffffff", live: "#b3400e", fresh: "#f4d160" },
  dark: { background: "#131311", card: "#21211e", color: "#f8f5ec", soft: "#c3bdae", rule: "#3d3c36", band: "#2f2f2a", accent: "#8fcb9e", onAccent: "#10130f", live: "#ff8a5c", fresh: "#6b5410" },
} as const;
export type ProjectorTheme = keyof typeof PROJECTOR_THEMES;
export type ProjectorColours = Record<keyof (typeof PROJECTOR_THEMES)["light"], string>;

/** The theme as the style of the screen: every part of it takes its colours from these. */
export const themeVars = (theme: ProjectorTheme) =>
  Object.fromEntries(Object.entries(PROJECTOR_THEMES[theme]).map(([name, value]) => [`--pj-${name}`, value])) as React.CSSProperties;
export const pj = Object.fromEntries(Object.keys(PROJECTOR_THEMES.light).map((name) => [name, `var(--pj-${name})`])) as ProjectorColours;
