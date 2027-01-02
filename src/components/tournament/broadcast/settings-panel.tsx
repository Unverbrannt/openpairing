"use client";

// The broadcast's settings: how late the public sees the games, what happens
// with recognised results, and the projector's secret link and live boards.

import { useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { LiveSettingsFields, WholeNumberField } from "@/components/hall/live-settings-fields";
import { Button } from "@/components/ui/button";
import { BROADCAST_DELAY_MAX } from "@/lib/broadcast/view";
import type { ProjectorLive } from "@/lib/hall/projector-live";
import type { BroadcastSettingsInput } from "@/lib/validations/broadcast";
import type { MatchTarget } from "./broadcast-rows";
import { loadBroadcastSettings, renewProjectorLink, saveBroadcastSettings, saveProjectorLive, type BroadcastSettings } from "./settings-api";

/** Typing "15" is one change, not two. */
const SAVE_MS = 600;

export function BroadcastSettingsPanel({ tournamentId, boards, onChanged }: { tournamentId: string; boards: readonly { key: string; label: string }[]; onChanged: () => Promise<void> }) {
  const t = useTranslations("broadcast");
  const th = useTranslations("hall");
  const [settings, setSettings] = useState<BroadcastSettings | null>(null);
  const [renewing, setRenewing] = useState(false);
  const timers = useRef(new Map<string, ReturnType<typeof setTimeout>>());

  useEffect(() => {
    let gone = false;
    void loadBroadcastSettings(tournamentId)
      .then((r) => {
        if (!gone && r.ok) setSettings(r.data);
      })
      .catch(() => undefined);
    return () => {
      gone = true;
    };
  }, [tournamentId]);

  if (!settings) return null;

  const later = (what: string, run: () => Promise<{ ok: boolean; error?: string }>) => {
    clearTimeout(timers.current.get(what));
    timers.current.set(
      what,
      setTimeout(() => {
        void run()
          .then(async (r) => {
            if (r.ok) toast.success(t("settingsSaved"), { id: "broadcast-settings" });
            else toast.error(r.error ?? t("settingsFailed"));
            if (r.ok && what === "broadcastAutoResults") await onChanged();
          })
          .catch(() => toast.error(t("settingsFailed")));
      }, SAVE_MS),
    );
  };
  const change = <K extends keyof BroadcastSettingsInput>(key: K, value: NonNullable<BroadcastSettingsInput[K]>) => {
    setSettings({ ...settings, [key]: value });
    later(key, () => saveBroadcastSettings(tournamentId, { [key]: value }));
  };
  const changeLive = (projectorLive: ProjectorLive) => {
    setSettings({ ...settings, projectorLive });
    later("live", () => saveProjectorLive(tournamentId, projectorLive));
  };
  const link = settings.projectorKey && `${window.location.origin}/projector/${tournamentId}?key=${settings.projectorKey}`;
  const renew = async () => {
    if (link && !window.confirm(t("projectorRenewConfirm"))) return;
    setRenewing(true);
    try {
      const r = await renewProjectorLink(tournamentId);
      if (r.ok) setSettings({ ...settings, projectorKey: r.data.projectorKey });
      else toast.error(r.error ?? t("settingsFailed"));
    } catch {
      toast.error(t("settingsFailed"));
    } finally {
      setRenewing(false);
    }
  };
  const copy = () =>
    navigator.clipboard.writeText(link ?? "").then(
      () => toast.success(t("linkCopied")),
      () => toast.error(t("linkCopyFailed")),
    );

  return (
    <section aria-labelledby="broadcast-settings-heading" className="space-y-4" data-testid="broadcast-settings">
      <h3 id="broadcast-settings-heading" className="text-base font-semibold">
        {t("settingsHeading")}
      </h3>
      <div className="grid gap-4 md:grid-cols-2">
        <div className="space-y-4 rounded-md border p-4 text-sm">
          <h4 className="font-semibold">{t("settingsPublic")}</h4>
          <div className="space-y-1">
            <WholeNumberField name="delay" label={t("delayMinutes")} value={settings.broadcastDelayMinutes} limits={[0, BROADCAST_DELAY_MAX]} onChange={(n) => change("broadcastDelayMinutes", n)} />
            <p className="text-xs text-[color:var(--bg-muted)]">{t("delayHelp", { max: BROADCAST_DELAY_MAX })}</p>
          </div>
          <label className="flex items-start gap-2">
            <input type="checkbox" className="mt-1" name="staffLive" checked={settings.broadcastStaffLive} onChange={(e) => change("broadcastStaffLive", e.target.checked)} />
            {t("staffLive")}
          </label>
          <fieldset className="space-y-1">
            <legend className="font-semibold">{t("recognised")}</legend>
            {[false, true].map((auto) => (
              <label key={String(auto)} className="flex items-start gap-2">
                <input type="radio" name="autoResults" className="mt-1" checked={settings.broadcastAutoResults === auto} onChange={() => change("broadcastAutoResults", auto)} />
                {t(auto ? "recognisedAuto" : "recognisedSuggest")}
              </label>
            ))}
            <p className="text-xs text-[color:var(--bg-muted)]">{t("recognisedHelp")}</p>
          </fieldset>
        </div>
        <div className="space-y-4 rounded-md border p-4 text-sm">
          <h4 className="font-semibold">{th("projector")}</h4>
          <div className="space-y-2">
            <p className="text-xs text-[color:var(--bg-muted)]">{t("projectorLinkHelp")}</p>
            {link && (
              <a href={link} target="_blank" rel="noopener noreferrer" className="block break-all underline" data-testid="projector-link">
                {link}
              </a>
            )}
            <div className="flex flex-wrap gap-2">
              {link && (
                <Button type="button" size="sm" variant="outline" onClick={() => void copy()}>
                  {t("copyLink")}
                </Button>
              )}
              <Button type="button" size="sm" variant="outline" disabled={renewing} onClick={() => void renew()} data-testid="projector-renew">
                {t(link ? "projectorRenew" : "projectorCreate")}
              </Button>
            </div>
          </div>
          <h5 className="font-semibold">{th("liveSettings")}</h5>
          <LiveSettingsFields live={settings.projectorLive} onChange={changeLive} boards={boards} />
        </div>
      </div>
    </section>
  );
}

/** The boards of the latest round that has games to link, as the projector names them. */
export function boardsOf(matchTargets: Record<string, MatchTarget[]>, rounds: readonly { id: string; roundNumber: number }[]): { key: string; label: string }[] {
  const latest = [...rounds].sort((a, b) => b.roundNumber - a.roundNumber).find((r) => (matchTargets[r.id]?.length ?? 0) > 0);
  const boards = new Map<string, string>();
  for (const target of latest ? matchTargets[latest.id] : []) {
    // The number is shown by itself; an encounter's label carries the game too ("3.1: ").
    if (target.boardKey && !boards.has(target.boardKey)) boards.set(target.boardKey, target.label.replace(/^\d+(\.\d+)?: /, ""));
  }
  return [...boards].map(([key, label]) => ({ key, label }));
}
