"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { ConfirmDialog } from "@/components/league/confirm-dialog";
import { localeNativeNames } from "@/i18n/config";
import { useFormat } from "@/i18n/use-format";
import { ANNOUNCEMENT_LOCALES, ANNOUNCEMENT_SECTIONS, MAX_ANNOUNCEMENT_BYTES, type AnnouncementOptions } from "@/lib/announcement/options";
import type { AnnouncementState } from "@/lib/announcement/store";
import { apiFetch } from "@/lib/client/api-fetch";

const ROW = { display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center" } as const;
const NOTE = { borderLeft: "3px solid var(--bg-warn)", background: "var(--bg-bg2)", padding: "10px 12px", fontSize: "0.8125rem" } as const;

/** The published announcement, a PDF of one's own in its place, or one made from the tournament's data. */
export function AnnouncementEditor({ tournamentId, initial, publicAddress, isPublic }: { tournamentId: string; initial: AnnouncementState; publicAddress: string; isPublic: boolean }) {
  const t = useTranslations("announcement");
  const tc = useTranslations("common");
  const tm = useTranslations("matchFormat");
  const format = useFormat();
  const api = `/api/tournaments/${tournamentId}/announcement`;
  const [state, setState] = useState(initial);
  const [draft, setDraft] = useState(initial.options);
  const [busy, setBusy] = useState(false);
  const [deleting, setDeleting] = useState(false);
  /** The address of the preview on show; gone with the next change. */
  const [preview, setPreview] = useState<string | null>(null);
  const pdfInput = useRef<HTMLInputElement>(null);
  const logoInput = useRef<HTMLInputElement>(null);

  const change = (part: Partial<AnnouncementOptions>) => {
    setDraft({ ...draft, ...part });
    setPreview(null);
  };

  async function send(path: string, options: Parameters<typeof apiFetch>[1], done?: string): Promise<boolean> {
    setBusy(true);
    try {
      const res = await apiFetch<AnnouncementState>(path, { ...options, errorBody: "lenient" });
      if (!res.ok) {
        toast.error(res.error || tc("actionFailed"));
        return false;
      }
      setState(res.data);
      if (done) toast.success(done);
      return true;
    } catch {
      toast.error(tc("actionFailed"));
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function upload(kind: "file" | "logo", file: File | undefined) {
    if (!file) return;
    if (kind === "file" && file.size > MAX_ANNOUNCEMENT_BYTES) return void toast.error(t("uploadHint", { mb: MAX_ANNOUNCEMENT_BYTES / 1024 / 1024 }));
    const body = new FormData();
    body.set("kind", kind);
    body.set("file", file);
    if (await send(api, { method: "POST", rawBody: body }, kind === "file" ? t("published") : undefined)) setPreview(null);
  }

  async function showPreview() {
    const texts = draft.texts.filter((x) => x.title.trim() || x.text.trim());
    if (texts.some((x) => !x.title.trim() || !x.text.trim())) return void toast.error(t("textIncomplete"));
    if (await send(api, { method: "PUT", body: { ...draft, texts } })) setPreview(`${api}/preview?v=${Date.now()}`);
  }

  const publicUrl = `/api/public/tournaments/${publicAddress}/announcement`;
  const changed = [...state.changed.facts.map((k) => t(`sections.${k}`)), ...(state.changed.options ? [t("ownChoices")] : [])];
  return (
    <>
      <section className="bg-form-card space-y-4" data-testid="announcement-file">
        <h3 className="bg-h3" style={{ margin: 0 }}>{t("onPage")}</h3>
        {state.file ? (
          <>
            <p style={{ margin: 0, fontSize: "0.8125rem" }}>
              {state.file.source === "UPLOAD" ? t("sourceUpload", { name: state.file.fileName }) : t("sourceGenerated")} · {t("updated", { date: format.dateTime(state.file.publishedAt) })}
            </p>
            {!isPublic && <p style={{ margin: 0, fontSize: "0.8125rem" }}>{t("draftNote")}</p>}
            {changed.length > 0 && (
              <div style={NOTE} role="status" data-testid="announcement-outdated">
                <p style={{ margin: "0 0 8px" }}>{t("outdated", { list: changed.join(", ") })}</p>
                <button type="button" className="bg-btn sm" disabled={busy} onClick={() => void showPreview()}>{t("renew")}</button>
              </div>
            )}
          </>
        ) : (
          <p style={{ margin: 0, fontSize: "0.8125rem" }}>{t("none")}</p>
        )}
        <div style={ROW}>
          {state.file && isPublic && (
            <>
              <a className="bg-btn sm" href={`${publicUrl}?v=${state.file.publishedAt}`} target="_blank" rel="noopener">{t("view")}</a>
              <a className="bg-btn sm ghost" href={`${publicUrl}?download=1`}>{tm("download")}</a>
            </>
          )}
          <button type="button" className="bg-btn sm" disabled={busy} onClick={() => pdfInput.current?.click()}>{state.file ? t("replace") : t("upload")}</button>
          {state.file && <button type="button" className="bg-btn sm ghost" disabled={busy} onClick={() => setDeleting(true)}>{tc("delete")}</button>}
          <span style={{ fontSize: "0.75rem", color: "var(--bg-muted)" }}>{t("uploadHint", { mb: MAX_ANNOUNCEMENT_BYTES / 1024 / 1024 })}</span>
        </div>
        <input
          ref={pdfInput}
          type="file"
          accept="application/pdf,.pdf"
          hidden
          aria-label={t("upload")}
          data-testid="announcement-pdf"
          onChange={(e) => {
            void upload("file", e.target.files?.[0]);
            e.target.value = "";
          }}
        />
      </section>

      <section className="bg-form-card space-y-4" data-testid="announcement-make">
        <h3 className="bg-h3" style={{ margin: 0 }}>{t("make")}</h3>
        {state.missing.length > 0 && (
          <div style={NOTE} data-testid="announcement-missing">
            <p style={{ margin: 0 }}>{t("missing")}</p>
            <ul style={{ margin: "4px 0", paddingInlineStart: 18 }}>
              {state.missing.map((key) => <li key={key}>{t(`sections.${key}`)}</li>)}
            </ul>
            <Link href={`/tournaments/${tournamentId}/edit`} style={{ textDecoration: "underline" }}>{t("toSettings")}</Link>
          </div>
        )}
        <fieldset style={{ border: 0, padding: 0, margin: 0 }}>
          <legend className="bg-label">{t("shown")}</legend>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(190px, 1fr))", gap: "6px 12px", marginTop: 6 }}>
            {ANNOUNCEMENT_SECTIONS.map((key) => (
              <label key={key} style={{ display: "flex", alignItems: "flex-start", gap: 8, fontSize: "0.8125rem" }}>
                <input type="checkbox" checked={!draft.hidden.includes(key)} onChange={(e) => change({ hidden: e.target.checked ? draft.hidden.filter((k) => k !== key) : [...draft.hidden, key] })} /> {t(`sections.${key}`)}
              </label>
            ))}
          </div>
        </fieldset>
        <label className="bg-field" style={{ maxWidth: 260, marginTop: 14 }}>
          <span className="bg-label">{t("language")}</span>
          <select className="bg-input" value={draft.locale} onChange={(e) => change({ locale: e.target.value })}>
            {ANNOUNCEMENT_LOCALES.map((l) => <option key={l} value={l}>{localeNativeNames[l]}</option>)}
          </select>
        </label>
        <label className="bg-field">
          <span className="bg-label">{t("introText")}</span>
          <textarea className="bg-input" rows={3} maxLength={3000} value={draft.intro} onChange={(e) => change({ intro: e.target.value })} />
        </label>
        {draft.texts.map((own, i) => {
          const set = (part: Partial<typeof own>) => change({ texts: draft.texts.map((x, at) => (at === i ? { ...x, ...part } : x)) });
          return (
            <div key={i} className="space-y-2" style={{ borderTop: "1px solid var(--bg-rule)", paddingTop: 10 }}>
              <label className="bg-field">
                <span className="bg-label">{t("textTitle")}</span>
                <input className="bg-input" maxLength={120} value={own.title} onChange={(e) => set({ title: e.target.value })} />
              </label>
              <label className="bg-field">
                <span className="bg-label">{t("textBody")}</span>
                <textarea className="bg-input" rows={4} maxLength={5000} value={own.text} onChange={(e) => set({ text: e.target.value })} />
              </label>
              <button type="button" className="bg-btn sm ghost" onClick={() => change({ texts: draft.texts.filter((_, at) => at !== i) })}>{t("removeText")}</button>
            </div>
          );
        })}
        {draft.texts.length < 10 && <button type="button" className="bg-btn sm ghost" onClick={() => change({ texts: [...draft.texts, { title: "", text: "" }] })}>{t("addText")}</button>}
        <div style={ROW}>
          {state.hasLogo && (
            <label style={{ display: "flex", gap: 8, fontSize: "0.8125rem" }}>
              <input type="checkbox" checked={draft.logo} onChange={(e) => change({ logo: e.target.checked })} /> {t("showLogo")}
            </label>
          )}
          <button type="button" className="bg-btn sm ghost" disabled={busy} onClick={() => logoInput.current?.click()}>{state.hasLogo ? t("replaceLogo") : t("addLogo")}</button>
          {state.hasLogo && (
            <button type="button" className="bg-btn sm ghost" disabled={busy} onClick={() => void send(`${api}?what=logo`, { method: "DELETE" }).then(() => setPreview(null))}>{t("removeLogo")}</button>
          )}
          <input
            ref={logoInput}
            type="file"
            accept="image/png,image/jpeg,image/webp"
            hidden
            aria-label={t("addLogo")}
            data-testid="announcement-logo"
            onChange={(e) => {
              void upload("logo", e.target.files?.[0]);
              e.target.value = "";
            }}
          />
        </div>
        <label style={{ display: "flex", gap: 8, fontSize: "0.8125rem" }}>
          <input type="checkbox" checked={draft.qr} onChange={(e) => change({ qr: e.target.checked })} /> {t("showQr")}
        </label>
        <button type="button" className="bg-btn acc" disabled={busy} onClick={() => void showPreview()}>{t("preview")}</button>
        {preview && (
          <div className="space-y-2" data-testid="announcement-preview" ref={(el) => el?.scrollIntoView({ block: "nearest" })}>
            <iframe src={preview} title={t("preview")} style={{ width: "100%", height: "min(80vh, 900px)", border: "1px solid var(--bg-rule)" }} />
            <div style={ROW}>
              <button type="button" className="bg-btn acc" disabled={busy} onClick={() => void send(`${api}/publish`, { method: "POST" }, t("published")).then((ok) => ok && setPreview(null))}>{t("publish")}</button>
              <a className="bg-btn ghost" href={preview} target="_blank" rel="noopener">{t("openPreview")}</a>
              {state.file && <span style={{ fontSize: "0.75rem", color: "var(--bg-muted)" }}>{t("replacesFile")}</span>}
            </div>
          </div>
        )}
      </section>
      <ConfirmDialog
        open={deleting}
        title={t("deleteTitle")}
        description={t("deleteText")}
        confirmLabel={tc("delete")}
        busy={busy}
        destructive
        testId="announcement-delete"
        onCancel={() => setDeleting(false)}
        onConfirm={() => void send(api, { method: "DELETE" }).then((ok) => ok && setDeleting(false))}
      />
    </>
  );
}
