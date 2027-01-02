"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { mergedDetails, playerDetailsSchema, type PlayerDetails } from "@/lib/player-details/fields";
import { savePlayerDetails } from "./player-details-api";

/** After a registration: are its details the profile's from now on? Asked, never done by itself. */
export function SaveToProfile({ profile, form, onClose }: { profile: PlayerDetails | null; form: Partial<PlayerDetails>; onClose: () => void }) {
  const t = useTranslations("playerDetails");
  const [busy, setBusy] = useState(false);

  async function save() {
    const details = playerDetailsSchema.safeParse(mergedDetails(profile, form));
    if (!details.success) return onClose();
    setBusy(true);
    const res = await savePlayerDetails(details.data);
    setBusy(false);
    if (!res.ok) {
      toast.error(res.error || t("notSaved"));
      return;
    }
    toast.success(t("saved"));
    onClose();
  }

  return (
    <div role="group" aria-labelledby="save-to-profile" data-testid="save-to-profile" className="bg-panel" style={{ padding: "12px 14px", display: "flex", flexDirection: "column", gap: 10 }}>
      <p id="save-to-profile" style={{ margin: 0, fontSize: "0.8125rem" }}>{t(profile ? "askChanged" : "askFirst")}</p>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        <button type="button" className="bg-btn acc sm" disabled={busy} onClick={() => void save()}>{t("askYes")}</button>
        <button type="button" className="bg-btn ghost sm" disabled={busy} onClick={onClose}>{t("askNo")}</button>
      </div>
    </div>
  );
}
