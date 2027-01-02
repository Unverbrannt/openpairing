"use client";

import { commonFormat } from "@/lib/hall/match-rows";
import { useEffect, useMemo, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { apiFetch } from "@/lib/client/api-fetch";
import { projectorRows } from "@/lib/hall/projector-rows";
import type { ProjectorBrackets } from "@/lib/hall/load-projector-brackets";
import { projectorStandings } from "@/lib/hall/projector-standings";
import { PROJECTOR_DEFAULTS, readProjectorSettings, shownView, usesBoards, type ProjectorSettings } from "@/lib/hall/projector-view";
import type { KioskPairingsSnapshot, KioskStandingsSnapshot } from "@/lib/kiosk/types";
import { renderStageRoundLabel } from "@/lib/stages/round-label";
import { useGameFormat } from "@/components/match-format/game-format";
import { BracketBoard } from "./bracket-board";
import { ClockFace } from "./clock-face";
import { ClockScreen } from "./clock-screen";
import { LiveBoards } from "./live-boards";
import { PairingGrid } from "./pairing-grid";
import { PROJECTOR_FONT, pj, themeVars, type ProjectorTheme } from "./projector-design";
import { ProjectorHeader } from "./projector-header";
import { RoundBoard, type RoundFacts } from "./round-board";
import { ProjectorSettingsPanel } from "./projector-settings";
import { StandingsBoard } from "./standings-board";
import { useLiveSlots } from "./use-live-slots";
import { usePolled } from "./use-polled";
import { useRoundClock } from "./use-round-clock";

const POLL_MS = 5_000;
/** The standings follow a result at once; the bracket is heavier to read. */
const STANDINGS_POLL_MS = 2_000;
const BRACKET_POLL_MS = 5_000;
/** Failed polls in a row before the screen says that it may be out of date. */
const FAILURES_SHOWN = 3;
const THEME_KEY = "openpairing.projector.theme";
/** The round clock: beside the pairings, alone on the screen, or not at all. */
const CLOCK_KEY = "openpairing.projector.clock";
const CLOCK_MODES = ["small", "full", "off"] as const;
type ClockMode = (typeof CLOCK_MODES)[number];
/** What the screen shows (`ProjectorSettings`). */
const VIEW_KEY = "openpairing.projector.view";

/** How much of the height the pairings below the boards take, in percent. */
const belowShare = (places: number) => Math.min(40, 14 + places * 2);

/**
 * The current round on one screen: every pairing as large as it fits, the
 * games broadcast live, both, the standings or the bracket (`shownView`), read
 * again every few seconds, never delayed. Nothing to edit; the display switches show while the mouse
 * moves. `query` is the secret link's key ("?key=…"), "" for who is signed in.
 */
export function Projector({ initial, api, query, hasBracket }: { initial: KioskPairingsSnapshot; api: string; query: string; hasBracket: boolean }) {
  const snapshotUrl = `${api}/pairings${query}`;
  const t = useTranslations("hall");
  const tc = useTranslations("common");
  const tk = useTranslations("kiosk");
  const ts = useTranslations("standings");
  const tClock = useTranslations("clock");
  const tRoot = useTranslations();
  const tStats = useTranslations("stats");
  const locale = useLocale();
  const formatLabel = useGameFormat();
  const [snapshot, setSnapshot] = useState(initial);
  const [failures, setFailures] = useState(0);
  const [theme, setTheme] = useState<ProjectorTheme>("light");
  const [controls, setControls] = useState(true);
  const [clockMode, setClockMode] = useState<ClockMode>("small");
  const { clock, now } = useRoundClock(`${api}/clock${query}`);
  const [settings, setSettings] = useState<ProjectorSettings>(PROJECTOR_DEFAULTS);
  const [choosing, setChoosing] = useState(false);
  /** Counts the changes of page. */
  const [turn, setTurn] = useState(0);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const abort = new AbortController();
    const poll = async () => {
      try {
        const r = await apiFetch<KioskPairingsSnapshot>(snapshotUrl, { cache: "no-store", signal: abort.signal });
        // The same answer keeps the rows, and with them the highlights.
        if (r.ok) setSnapshot((before) => (JSON.stringify(before) === JSON.stringify(r.data) ? before : r.data));
        setFailures((n) => (r.ok ? 0 : n + 1));
      } catch {
        if (abort.signal.aborted) return;
        setFailures((n) => n + 1);
      }
      timer = setTimeout(poll, POLL_MS);
    };
    timer = setTimeout(poll, POLL_MS);
    return () => {
      abort.abort();
      clearTimeout(timer);
    };
  }, [snapshotUrl]);

  useEffect(() => {
    try {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- the stored choice is known in the browser only
      if (localStorage.getItem(THEME_KEY) === "dark") setTheme("dark");
      const stored = CLOCK_MODES.find((m) => m === localStorage.getItem(CLOCK_KEY));
      if (stored) setClockMode(stored);
      setSettings(readProjectorSettings(localStorage.getItem(VIEW_KEY)));
    } catch {
      // No storage: the light design.
    }
    let hide = setTimeout(() => setControls(false), 6_000);
    const show = () => {
      setControls(true);
      clearTimeout(hide);
      hide = setTimeout(() => setControls(false), 3_000);
    };
    window.addEventListener("pointermove", show);
    window.addEventListener("keydown", show);
    return () => {
      clearTimeout(hide);
      window.removeEventListener("pointermove", show);
      window.removeEventListener("keydown", show);
    };
  }, []);

  useEffect(() => {
    const timer = setInterval(() => setTurn((n) => n + 1), settings.seconds * 1000);
    return () => clearInterval(timer);
  }, [settings.seconds]);

  const separator = useMemo(() => new Intl.NumberFormat(locale).formatToParts(1.5).find((p) => p.type === "decimal")?.value ?? ".", [locale]);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- the labels follow the locale, like `tc`
  const rows = useMemo(() => projectorRows(snapshot, separator, (name) => `${tc("group")} ${name}`, formatLabel), [snapshot, separator, tc]);
  const shownRound = snapshot.variant === "empty" ? null : snapshot.round;
  const { games, onShow, all, live, offset, chooseLive } = useLiveSlots(api, query, usesBoards(settings.view) || choosing, shownRound);
  const view = shownView(settings, { round: shownRound, clock, now, games: onShow, hasBracket });
  const table = usePolled<KioskStandingsSnapshot>(`${api}/standings${query}`, view === "standings", STANDINGS_POLL_MS);
  const tree = usePolled<ProjectorBrackets>(`${api}/bracket${query}`, view === "bracket", BRACKET_POLL_MS);
  const numbers = usePolled<{ round: RoundFacts | null }>(`${api}/round${query}`, view === "round", BRACKET_POLL_MS);
  const standings = useMemo(() => table && projectorStandings(table, (name) => `${tc("group")} ${name}`), [table, tc]);
  const clockAlone = clock !== null && now !== null && clockMode === "full";
  // Below the boards: who is not on a board above; everybody where all are.
  const below = useMemo(() => {
    if (view !== "both") return [];
    const pairings = rows.filter((r) => r.kind === "pairing");
    const onBoard = new Set(onShow.map((g) => g.pairingId));
    const others = pairings.filter((r) => !onBoard.has(r.id));
    return others.length > 0 ? others : pairings;
  }, [view, rows, onShow]);
  const places = Math.min(settings.rows, Math.max(1, below.length));

  const round =
    snapshot.variant === "empty" ? "" : snapshot.stageRoundLabel ? renderStageRoundLabel(snapshot.stageRoundLabel, tRoot) : `${tc("round")} ${snapshot.round}`;
  // A round under way counts with the results so far.
  const heading =
    view === "standings" && !clockAlone
      ? standings?.open
        ? ts("interim", { ...standings.open })
        : standings?.round != null
          ? ts("afterRound", { round: standings.round })
          : ts("standings")
      : view === "round" && !clockAlone
        ? tStats("roundInNumbers", { round: numbers?.round?.round ?? shownRound ?? 1 })
      : [round, formatLabel(commonFormat(snapshot) ?? {})].filter(Boolean).join(" · ");
  const toggleTheme = () => {
    const next = theme === "light" ? "dark" : "light";
    setTheme(next);
    try {
      localStorage.setItem(THEME_KEY, next);
    } catch {
      // The choice then lasts until the window is closed.
    }
  };
  const nextClockMode = CLOCK_MODES[(CLOCK_MODES.indexOf(clockMode) + 1) % CLOCK_MODES.length];
  const switchClock = () => {
    setClockMode(nextClockMode);
    try {
      localStorage.setItem(CLOCK_KEY, nextClockMode);
    } catch {
      // As the design.
    }
  };
  const choose = (next: ProjectorSettings) => {
    setSettings(next);
    try {
      localStorage.setItem(VIEW_KEY, JSON.stringify(next));
    } catch {
      // As the design.
    }
  };
  const shown = controls || choosing;
  const button: React.CSSProperties = { border: `1px solid ${pj.color}`, borderRadius: 6, background: pj.card, color: pj.color, padding: "6px 14px", fontSize: 15 };

  return (
    <div
      data-testid="projector"
      data-theme={theme}
      data-view={view}
      style={{ position: "fixed", inset: 0, zIndex: 50, display: "flex", flexDirection: "column", gap: "1.2vh", padding: "1.2vh 1.4vw 1.8vh", ...themeVars(theme), background: pj.background, color: pj.color, fontFamily: PROJECTOR_FONT, cursor: shown ? undefined : "none" }}
    >
      <ProjectorHeader name={snapshot.tournamentName} round={heading} offset={offset}>
        {failures >= FAILURES_SHOWN && (
          <span role="status" style={{ fontSize: "2.2vh", fontWeight: 400, whiteSpace: "nowrap" }}>
            ⚠ {t("connectionLost")}
          </span>
        )}
        {clock && now !== null && clockMode === "small" && <ClockFace clock={clock} now={now} />}
      </ProjectorHeader>
      <div style={{ flex: 1, minHeight: 0, minWidth: 0, position: "relative" }}>
        {clockAlone && <ClockScreen clock={clock} now={now} />}
        {!clockAlone && view === "standings" && standings && (standings.rows.length > 0 ? <StandingsBoard standings={standings} turn={turn} /> : <p style={{ padding: "4vh 0", fontSize: "4vh" }}>{tk("noStandingsYet")}</p>)}
        {!clockAlone && view === "bracket" && tree && <BracketBoard brackets={tree.brackets} turn={turn} />}
        {!clockAlone && view === "round" && numbers && (numbers.round ? <RoundBoard round={numbers.round} /> : <p style={{ padding: "4vh 0", fontSize: "4vh" }}>{tStats("noRoundYet")}</p>)}
        {!clockAlone && rows.length === 0 && view === "pairings" && <p style={{ padding: "4vh 0", fontSize: "4vh" }}>{tk("noPairingsYet")}</p>}
        {!clockAlone && rows.length > 0 && view === "pairings" && <PairingGrid rows={rows} turn={turn} team={snapshot.variant === "team"} />}
        {!clockAlone && (view === "live" || view === "both") && (
          <div style={{ position: "absolute", inset: 0, display: "flex", flexDirection: "column", gap: "1.2vh" }}>
            <div style={{ flex: 1, minHeight: 0 }}>
              <LiveBoards games={games} />
            </div>
            {view === "both" && below.length > 0 && (
              <div data-testid="projector-below" style={{ flex: `0 0 ${belowShare(places)}%`, position: "relative" }}>
                <PairingGrid rows={below} places={places} turn={turn} team={snapshot.variant === "team"} />
              </div>
            )}
          </div>
        )}
      </div>
      <div
        data-testid="projector-controls"
        style={{ position: "absolute", insetInlineEnd: "1.4vw", bottom: "1.4vh", display: "flex", gap: 8, opacity: shown ? 1 : 0, pointerEvents: shown ? "auto" : "none", transition: "opacity 0.2s" }}
      >
        {choosing && (
          <ProjectorSettingsPanel
            settings={settings}
            onChange={choose}
            live={live}
            onLive={chooseLive}
            games={all}
            hasBracket={hasBracket}
            style={{ position: "absolute", insetInlineEnd: 0, bottom: "calc(100% + 8px)", border: `1px solid ${pj.color}`, borderRadius: 10, background: pj.card, color: pj.color }}
          />
        )}
        <button type="button" style={button} aria-expanded={choosing} onClick={() => setChoosing((c) => !c)} data-testid="projector-view">
          {t("view")}
        </button>
        {clock && (
          <button type="button" style={button} onClick={switchClock} data-testid="projector-clock">
            {tClock(`mode.${nextClockMode}`)}
          </button>
        )}
        <button type="button" style={button} onClick={toggleTheme}>
          {t(theme === "light" ? "dark" : "light")}
        </button>
        <button type="button" style={button} onClick={() => void (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen())}>
          {t("fullscreen")}
        </button>
      </div>
    </div>
  );
}
