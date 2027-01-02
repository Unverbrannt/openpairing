"use client";

// What the projector shows, chosen on the screen itself and kept in this browser.

import { useTranslations } from "next-intl";
import type { ProjectorGame } from "@/lib/hall/projector-games";
import { boardKey, type ProjectorLive } from "@/lib/hall/projector-live";
import { PROJECTOR_LIMITS, PROJECTOR_VIEWS, usesBoards, type ProjectorSettings } from "@/lib/hall/projector-view";
import { LiveSettingsFields, WholeNumberField } from "./live-settings-fields";

const VIEW_LABEL = { pairings: "viewPairings", live: "viewLive", both: "viewBoth", auto: "viewAuto", round: "viewRound" } as const;
const isTable = (v: ProjectorSettings["view"]): v is "standings" | "bracket" => v === "standings" || v === "bracket";

type LimitKey = keyof typeof PROJECTOR_LIMITS;

export function ProjectorSettingsPanel({
  settings,
  onChange,
  live,
  onLive,
  games,
  hasBracket,
  style,
}: {
  settings: ProjectorSettings;
  onChange: (next: ProjectorSettings) => void;
  /** The live boards' settings, the same on every projector of the tournament. */
  live: ProjectorLive;
  onLive: (next: ProjectorLive) => void;
  games: readonly ProjectorGame[];
  /** A tournament without a bracket does not offer it. */
  hasBracket: boolean;
  style: React.CSSProperties;
}) {
  const t = useTranslations("hall");
  const tn = useTranslations("publicNav");
  const tk = useTranslations("kiosk");
  const { view, then } = settings;
  const number = (key: LimitKey, label: string) => <WholeNumberField name={key} label={label} value={settings[key]} limits={PROJECTOR_LIMITS[key]} onChange={(n) => onChange({ ...settings, [key]: n })} />;
  const radio = <K extends "view" | "then">(name: K, value: ProjectorSettings[K], label: string) => (
    <label key={value} style={{ display: "flex", gap: 8, alignItems: "baseline" }}>
      <input type="radio" name={name} value={value} checked={settings[name] === value} onChange={() => onChange({ ...settings, [name]: value })} />
      {label}
    </label>
  );
  const boards = [...new Map(games.flatMap((g) => (boardKey(g) === null ? [] : [[boardKey(g)!, { key: boardKey(g)!, label: `${g.white.name} – ${g.black.name}` }] as const]))).values()];
  return (
    <div data-testid="projector-settings" role="group" aria-label={t("view")} style={{ ...style, display: "grid", gap: 8, padding: 14, width: 360, maxWidth: "92vw", maxHeight: "78vh", overflowY: "auto", fontSize: 15, lineHeight: 1.35 }}>
      {PROJECTOR_VIEWS.filter((v) => v !== "bracket" || hasBracket).map((v) => radio("view", v, isTable(v) ? tn(v) : t(VIEW_LABEL[v])))}
      {view === "auto" && (
        <>
          <strong>{t("thenTo")}</strong>
          {radio("then", "live", t("viewLive"))}
          {radio("then", "both", t("viewBoth"))}
          <strong>{t("lead")}</strong>
          {number("leadMinutes", t("minutes"))}
          {number("leadSeconds", t("seconds"))}
          <span style={{ fontSize: 13 }}>{t("autoHint")}</span>
        </>
      )}
      {(view === "both" || (view === "auto" && then === "both")) && number("rows", t("rowsBelow"))}
      {number("seconds", isTable(view) ? tk("intervalSeconds") : t("every"))}
      {usesBoards(view) && (
        <>
          <strong style={{ borderTop: "1px solid currentColor", paddingTop: 8 }}>{t("liveSettings")}</strong>
          <LiveSettingsFields live={live} onChange={onLive} boards={boards} />
        </>
      )}
      {usesBoards(view) && games.length === 0 && <span role="status" style={{ fontSize: 13 }}>{t("noLive")}</span>}
    </div>
  );
}
