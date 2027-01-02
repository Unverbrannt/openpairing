"use client";

import { useTranslations } from "next-intl";
import { clockAt, clockText, type RoundClock } from "@/lib/hall/clock";

/** Colours of each phase; the words above the time say the same. */
const COLOURS = {
  before: { background: "#0b4f2f", color: "#ffffff" },
  grace: { background: "#ffc400", color: "#000000" },
  expired: { background: "#a3140a", color: "#ffffff" },
} as const;

export function useClockWords() {
  const t = useTranslations("clock");
  return (clock: RoundClock, now: number) => {
    const state = clockAt(clock, now);
    return { ...state, title: state.phase === "before" ? t("startsIn", { round: clock.round }) : t(state.phase), time: state.phase === "expired" ? null : clockText(state.seconds), pausedText: state.paused && state.phase !== "expired" ? t("paused") : null };
  };
}

/** The countdown to the round, then the grace period, in one line. */
export function ClockFace({ clock, now }: { clock: RoundClock; now: number }) {
  const words = useClockWords()(clock, now);
  return (
    <span data-testid="clock" data-phase={words.phase} style={{ ...COLOURS[words.phase], display: "inline-flex", alignItems: "baseline", gap: "0.5em", padding: "0 0.5em", borderRadius: "0.25em", whiteSpace: "nowrap", fontVariantNumeric: "tabular-nums" }}>
      <span style={{ fontSize: "0.6em", fontWeight: 400 }}>{words.pausedText ? `${words.title} (${words.pausedText})` : words.title}</span>
      {words.time !== null && <span data-testid="clock-time">{words.time}</span>}
    </span>
  );
}
