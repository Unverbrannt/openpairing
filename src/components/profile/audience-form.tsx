"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { apiFetch } from "@/lib/client/api-fetch";
import type { AudienceSettings } from "@/lib/profile/audience";

const AUDIENCES = ["PUBLIC", "OWNER", "OFF"] as const;
const MOST = 6;

/** Who sees the statistics and games of one's own profile, and which statistics stand on top. */
export function AudienceForm({ profileId, initial, stats }: { profileId: string; initial: AudienceSettings; stats: readonly string[] }) {
  const t = useTranslations("stats");
  const tc = useTranslations("common");
  const [value, setValue] = useState(initial);
  const [saving, setSaving] = useState(false);
  const set = <K extends keyof AudienceSettings>(key: K, next: AudienceSettings[K]) => setValue((v) => ({ ...v, [key]: next }));
  const save = async () => {
    setSaving(true);
    try {
      const res = await apiFetch<AudienceSettings>(`/api/account/player-profiles/${profileId}`, { method: "PUT", body: value });
      if (res.ok) {
        setValue(res.data);
        toast.success(t("settings.saved"));
      } else toast.error(res.error ?? t("settings.failed"));
    } catch {
      toast.error(t("settings.failed"));
    } finally {
      setSaving(false);
    }
  };
  const select = (key: "statsAudience" | "gamesAudience") => (
    <label className="bg-field" style={{ maxWidth: 280 }}>
      <span className="bg-label">{t(`settings.${key}`)}</span>
      <select className="bg-input" value={value[key]} onChange={(e) => set(key, e.target.value as AudienceSettings["statsAudience"])} name={key}>
        {AUDIENCES.map((a) => (
          <option key={a} value={a}>{t(`settings.${a}`)}</option>
        ))}
      </select>
    </label>
  );
  const box = (key: "nemesisPublic" | "badgesShown" | "yearReviewShown") => (
    <label className="flex items-center gap-2 text-sm">
      <input type="checkbox" name={key} checked={value[key]} onChange={(e) => set(key, e.target.checked)} />
      {t(`settings.${key}`)}
    </label>
  );
  return (
    <details style={{ marginTop: 12 }} data-testid="audience-form">
      <summary style={{ cursor: "pointer", fontWeight: 500 }}>{t("settings.title")}</summary>
      <div className="space-y-3" style={{ paddingTop: 12 }}>
        <div className="flex flex-wrap gap-4">
          {select("statsAudience")}
          {select("gamesAudience")}
        </div>
        {box("nemesisPublic")}
        {box("badgesShown")}
        {box("yearReviewShown")}
        <fieldset style={{ border: 0, padding: 0, margin: 0 }}>
          <legend className="bg-label">{t("settings.favourites", { max: MOST, count: value.favouriteStats.length })}</legend>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(220px, 1fr))", gap: 6 }}>
            {stats.map((key) => {
              const on = value.favouriteStats.includes(key);
              return (
                <label key={key} className="flex items-center gap-2 text-sm">
                  <input type="checkbox" name="favourite" value={key} checked={on} disabled={!on && value.favouriteStats.length >= MOST} onChange={() => set("favouriteStats", on ? value.favouriteStats.filter((k) => k !== key) : [...value.favouriteStats, key])} />
                  {t(`name.${key}`)}
                </label>
              );
            })}
          </div>
        </fieldset>
        <button type="button" className="bg-btn sm" onClick={save} disabled={saving}>
          {tc("save")}
        </button>
      </div>
    </details>
  );
}
