"use client";

import { useTranslations } from "next-intl";
import type { BroadcastSnapshot } from "@/lib/broadcast/snapshots";
import { AnimatedBoard } from "@/components/chess960/animated-board";
import { DelayNotice } from "@/components/public/delay-notice";
import { formatClock } from "@/lib/broadcast/clock";

const CARD: React.CSSProperties = {
  border: "1px solid var(--bg-rule)",
  background: "var(--bg-surface)",
  padding: 14,
};

const NAME_ROW: React.CSSProperties = {
  display: "flex",
  alignItems: "baseline",
  justifyContent: "space-between",
  gap: 12,
  fontSize: "1.125rem",
};

const CLOCK: React.CSSProperties = {
  fontSize: "0.875rem",
  color: "var(--bg-muted)",
};

/**
 * Kiosk live-boards view: LIVE games of the latest broadcast round first,
 * finished boards for the time the projector keeps them, too.
 */
export function KioskGamesView({ snapshot }: { snapshot: BroadcastSnapshot }) {
  const t = useTranslations("kiosk");
  const tb = useTranslations("broadcast");

  // A finished board stays as long as on the projector; the snapshot brings the time along.
  const now = Date.parse(snapshot.updatedAt) - (snapshot.undelayed ? 0 : snapshot.delayMinutes * 60_000);
  const shown = snapshot.games.filter((g) => g.status !== "FINISHED" || (g.endedAt !== null && Date.parse(g.endedAt) + snapshot.lingerMinutes * 60_000 > now));

  if (shown.length === 0) {
    return <p style={{ fontSize: "1.375rem", color: "var(--bg-muted)" }}>{t("noLiveGames")}</p>;
  }

  const latestRound = Math.max(...shown.map((g) => g.roundNumber));
  const games = shown
    .filter((g) => g.roundNumber === latestRound)
    .sort((a, b) => {
      const la = a.status === "LIVE" ? 0 : 1;
      const lb = b.status === "LIVE" ? 0 : 1;
      if (la !== lb) return la - lb;
      return (a.venueBoard ?? 999) - (b.venueBoard ?? 999);
    });

  return (
    <div data-testid="kiosk-games">
      <div
        style={{
          fontSize: "0.8125rem",
          letterSpacing: ".06em",
          color: "var(--bg-muted)",
          marginBottom: 12,
        }}
      >
        {t("round")} {latestRound}
      </div>
      <DelayNotice view={snapshot} />
      <ul
        style={{
          listStyle: "none",
          margin: 0,
          padding: 0,
          display: "grid",
          gridTemplateColumns: "repeat(auto-fill, minmax(260px, 1fr))",
          gap: 14,
        }}
      >
        {games.map((game) => (
          <li key={game.id} style={CARD}>
            <div style={{ ...NAME_ROW, marginBottom: 8 }}>
              <span style={{ fontFamily: "var(--bg-mono)", fontSize: "0.75rem", color: "var(--bg-muted)" }}>
                {game.venueBoard ?? "—"}
              </span>
              {game.phase === "interrupted" ? (
                <span style={CLOCK}>{tb("connectionLost")}</span>
              ) : game.status === "LIVE" ? (
                <span className="live">
                  <span className="dot" /> LIVE
                </span>
              ) : (
                <span style={CLOCK}>{game.resultTag ?? ""}</span>
              )}
            </div>
            <AnimatedBoard
              fen={game.currentFen}
              trail={game.trail}
              size="100%"
              ariaLabel={`${game.whiteName} – ${game.blackName}`}
            />
            <div style={{ ...NAME_ROW, marginTop: 8 }}>
              <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                {game.whiteName}
              </span>
              <span style={CLOCK}>{formatClock(game.whiteClockSec)}</span>
            </div>
            <div style={NAME_ROW}>
              <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                {game.blackName}
              </span>
              <span style={CLOCK}>{formatClock(game.blackClockSec)}</span>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
