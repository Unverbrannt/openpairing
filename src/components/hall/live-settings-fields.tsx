"use client";

// The live boards' settings: on the projector itself and in the broadcast tab.

import { useState } from "react";
import { useTranslations } from "next-intl";
import { LIVE_LIMITS, LIVE_SLOT_CHOICES, type ProjectorLive } from "@/lib/hall/projector-live";

const ROW: React.CSSProperties = { display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12 };
const FIELD: React.CSSProperties = { width: 88, padding: "3px 6px", border: "1px solid currentColor", borderRadius: 4, background: "transparent", color: "inherit" };

/** A whole number within its limits; what is typed beyond them is put right on leaving the field. */
export function WholeNumberField({ name, label, value, limits: [min, max], onChange }: { name: string; label: string; value: number; limits: readonly [number, number]; onChange: (n: number) => void }) {
  const [text, setText] = useState<string | null>(null);
  return (
    <label style={ROW}>
      {label}
      <input
        type="number"
        name={name}
        min={min}
        max={max}
        value={text ?? value}
        onChange={(e) => {
          setText(e.target.value);
          const n = e.target.valueAsNumber;
          if (Number.isInteger(n) && n >= min && n <= max) onChange(n);
        }}
        onBlur={() => {
          if (text) onChange(Math.min(max, Math.max(min, Math.round(Number(text)))));
          setText(null);
        }}
        style={FIELD}
      />
    </label>
  );
}

export function LiveSettingsFields({ live, onChange, boards }: { live: ProjectorLive; onChange: (next: ProjectorLive) => void; boards: readonly { key: string; label: string }[] }) {
  const t = useTranslations("hall");
  // A board fixed earlier that has no game now can still be taken out.
  const listed = [...boards, ...live.fixed.filter((key) => !boards.some((b) => b.key === key)).map((key) => ({ key, label: "" }))];
  const toggle = (key: string) => onChange({ ...live, fixed: live.fixed.includes(key) ? live.fixed.filter((k) => k !== key) : [...live.fixed, key] });
  const slots = [...new Set<number>([...LIVE_SLOT_CHOICES, live.slots])].sort((a, b) => a - b);
  return (
    <div data-testid="live-settings" style={{ display: "grid", gap: 8 }}>
      <label style={ROW}>
        {t("slots")}
        <select name="slots" value={live.slots} onChange={(e) => onChange({ ...live, slots: Number(e.target.value) })} style={FIELD}>
          {slots.map((n) => (
            <option key={n} value={n} style={{ color: "#000", background: "#fff" }}>
              {n}
            </option>
          ))}
        </select>
      </label>
      <WholeNumberField name="liveSeconds" label={t("everyLive")} value={live.seconds} limits={LIVE_LIMITS.seconds} onChange={(seconds) => onChange({ ...live, seconds })} />
      <WholeNumberField name="lingerMinutes" label={t("linger")} value={live.lingerMinutes} limits={LIVE_LIMITS.lingerMinutes} onChange={(lingerMinutes) => onChange({ ...live, lingerMinutes })} />
      <fieldset style={{ border: 0, padding: 0, margin: 0, minWidth: 0 }}>
        <legend style={{ fontWeight: 700 }}>{t("fixed")}</legend>
        <p style={{ fontSize: 13, margin: "2px 0 4px" }}>{listed.length === 0 ? t("fixedNone") : live.fixed.length >= live.slots ? t("fixedFull") : t("fixedHint")}</p>
        <div style={{ display: "grid", gap: 3, maxHeight: 180, overflowY: "auto" }}>
          {listed.map(({ key, label }) => (
            <label key={key} style={{ display: "flex", gap: 8, minWidth: 0 }}>
              <input type="checkbox" name="fixed" value={key} checked={live.fixed.includes(key)} disabled={!live.fixed.includes(key) && live.fixed.length >= LIVE_LIMITS.slots[1]} onChange={() => toggle(key)} />
              <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                <strong>{key}</strong> {label}
              </span>
            </label>
          ))}
        </div>
      </fieldset>
    </div>
  );
}
