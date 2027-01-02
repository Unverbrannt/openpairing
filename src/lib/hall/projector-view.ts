/**
 * What the projector shows: the pairings, the games broadcast live, both, the
 * standings or the bracket
 * (docs/plans/livechess-and-projector-views.md). Pure; lengths in px.
 */
import { z } from "zod";
import { clockAt, type RoundClock } from "./clock";

export const PROJECTOR_VIEWS = ["pairings", "live", "both", "auto", "standings", "bracket", "round"] as const;
export type ShownView = "pairings" | "live" | "both" | "standings" | "bracket" | "round";
/** The views with live boards: only they ask for the games. */
export const usesBoards = (view: (typeof PROJECTOR_VIEWS)[number]): boolean => view === "live" || view === "both" || view === "auto";

export const PROJECTOR_LIMITS = { rows: [1, 60], seconds: [3, 600], leadMinutes: [0, 600], leadSeconds: [0, 59] } as const;
const whole = (key: keyof typeof PROJECTOR_LIMITS, fallback: number) => z.number().int().min(PROJECTOR_LIMITS[key][0]).max(PROJECTOR_LIMITS[key][1]).catch(fallback);

/** Every value that does not fit is the default: the settings are read from the browser's storage. */
export const projectorSettingsSchema = z.object({
  view: z.enum(PROJECTOR_VIEWS).catch("pairings"),
  /** `auto`: what follows the pairings. */
  then: z.enum(["live", "both"]).catch("live"),
  /** Pairings below the boards at a time. */
  rows: whole("rows", 8),
  /** How long a page stays. */
  seconds: whole("seconds", 10),
  /** `auto`: so long before the round starts. */
  leadMinutes: whole("leadMinutes", 0),
  leadSeconds: whole("leadSeconds", 0),
});
export type ProjectorSettings = z.infer<typeof projectorSettingsSchema>;
export const PROJECTOR_DEFAULTS: ProjectorSettings = projectorSettingsSchema.parse({});

export function readProjectorSettings(stored: string | null): ProjectorSettings {
  try {
    return projectorSettingsSchema.parse(JSON.parse(stored ?? "{}") ?? {});
  } catch {
    return PROJECTOR_DEFAULTS;
  }
}

/**
 * The view to show now. `auto` follows the round clock; where the shown round
 * has none, the first move of a broadcast game is its start. Without any game
 * to show, the pairings stay.
 */
export function shownView(
  settings: ProjectorSettings,
  state: { round: number | null; clock: RoundClock | null; now: number | null; games: readonly { moveCount: number }[]; hasBracket?: boolean },
): ShownView {
  if (settings.view === "standings" || settings.view === "round") return settings.view;
  // Chosen in this browser for another tournament.
  if (settings.view === "bracket") return state.hasBracket ? "bracket" : "pairings";
  if (state.games.length === 0) return "pairings";
  if (settings.view !== "auto") return settings.view;
  const { clock, now } = state;
  if (clock && now !== null && clock.round === state.round) {
    const at = clockAt(clock, now);
    return at.phase !== "before" || at.seconds <= settings.leadMinutes * 60 + settings.leadSeconds ? settings.then : "pairings";
  }
  return state.games.some((g) => g.moveCount > 0) ? settings.then : "pairings";
}
