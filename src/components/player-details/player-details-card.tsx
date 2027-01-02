"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { toast } from "sonner";
import { playerDetailsSchema, type PlayerDetails, type RatingStates } from "@/lib/player-details/fields";
import { registrationDefaults } from "@/lib/validations/registration";
import { PlayerDetailsFields } from "./player-details-fields";
import { savePlayerDetails } from "./player-details-api";

/** The account's own player details; every registration starts with them. */
export function PlayerDetailsCard({ initial, states: shown, saved }: { initial: Partial<PlayerDetails>; states: RatingStates; saved: boolean }) {
  const t = useTranslations("playerDetails");
  const tc = useTranslations("common");
  const [states, setStates] = useState(shown);
  const form = useForm<PlayerDetails>({ resolver: zodResolver(playerDetailsSchema) as never, defaultValues: { ...registrationDefaults, ...initial } });
  const { handleSubmit, reset, formState } = form;

  async function onSubmit(details: PlayerDetails) {
    const res = await savePlayerDetails(details);
    if (!res.ok) {
      toast.error(res.error || tc("error"));
      return;
    }
    reset({ ...registrationDefaults, ...res.data.details });
    setStates(res.data.states);
    toast.success(t("saved"));
  }

  return (
    <form id="player-details" data-testid="player-details-card" className="bg-form-card" onSubmit={handleSubmit(onSubmit)} style={{ display: "flex", flexDirection: "column", gap: 18 }}>
      <p style={{ margin: 0, fontSize: "0.8125rem", color: "var(--bg-muted)" }}>{t(saved ? "hint" : "emptyHint")}</p>
      <PlayerDetailsFields form={form} fideList="FIDE_STANDARD" states={states} />
      <p style={{ margin: 0, fontSize: "0.75rem", color: "var(--bg-muted)" }}>{t("privacy")}</p>
      <button type="submit" className="bg-btn acc" disabled={formState.isSubmitting} style={{ alignSelf: "flex-start" }}>
        {t("save")}
      </button>
    </form>
  );
}
