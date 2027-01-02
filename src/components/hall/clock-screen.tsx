"use client";

// The round clock alone on the projector, below the same header as the other views.

import { useTranslations } from "next-intl";
import type { RoundClock } from "@/lib/hall/clock";
import { useClockWords } from "./clock-face";
import { pj } from "./projector-design";

export function ClockScreen({ clock, now }: { clock: RoundClock; now: number }) {
  const words = useClockWords()(clock, now);
  const t = useTranslations("clock");
  // The words say the phase too: nobody has to tell the colours apart.
  const mark = words.phase === "before" ? pj.accent : pj.live;
  const left = clock.graceMinutes > 0 ? words.seconds / (clock.graceMinutes * 60) : 0;
  return (
    <div
      data-testid="clock"
      data-phase={words.phase}
      className="projector-page"
      style={{ position: "absolute", inset: 0, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: "3vh", borderRadius: 10, border: `1px solid ${pj.rule}`, borderTop: `1.2vh solid ${mark}`, background: pj.card, textAlign: "center" }}
    >
      <div style={{ fontSize: words.time === null ? "min(15vh, 8vw)" : "min(8vh, 5vw)", lineHeight: 1.15, fontWeight: 650, color: words.time === null ? mark : pj.color }}>{words.title}</div>
      {words.time !== null && (
        <div data-testid="clock-time" style={{ fontSize: words.time.length > 5 ? "min(40vh, 20vw)" : "min(48vh, 30vw)", lineHeight: 0.95, fontWeight: 750, letterSpacing: "-0.02em", fontVariantNumeric: "tabular-nums", color: mark, opacity: words.paused ? 0.55 : 1 }}>
          {words.time}
        </div>
      )}
      {words.phase === "grace" && (
        <div aria-hidden="true" style={{ width: "60%", height: "1.6vh", borderRadius: "1vh", background: pj.band, overflow: "hidden" }}>
          <div style={{ width: `${Math.min(1, left) * 100}%`, height: "100%", background: mark, transition: "width 1s linear" }} />
        </div>
      )}
      {words.pausedText && <div style={{ fontSize: "min(6vh, 4vw)", fontWeight: 650 }}>{words.pausedText}</div>}
      {words.phase !== "before" && <div style={{ fontSize: "min(4vh, 3vw)", color: pj.soft }}>{t("roundGrace", { round: clock.round, minutes: clock.graceMinutes })}</div>}
    </div>
  );
}
