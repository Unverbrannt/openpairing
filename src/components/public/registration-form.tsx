"use client";

import { useState } from "react";
import { PlayerDetailsFields } from "@/components/player-details/player-details-fields";
import type { RatingStates } from "@/lib/player-details/fields";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { toast } from "sonner";
import {
  registrationFormSchema,
  registrationDefaults,
  type RegistrationFormValues,
} from "@/lib/validations/registration";
import type { EntrantValues } from "@/lib/registration/manage";
import { FIELD_OF, missingFields, type RegistrationField } from "@/lib/registration/requirements";
import { contactEmail } from "@/lib/validations/email";
import { requireSchoolGrade } from "@/lib/registration/school-grade";
import { FeePreview } from "@/components/fees/fee-text";
import type { FeeSettings } from "@/lib/fees/tiers";
import { ByeChoice, type ByeOffer } from "@/components/byes/bye-choice";
import { apiFetch } from "@/lib/client/api-fetch";

export interface TournamentConsentInfo {
  /** Tournament's current privacy notice version. Required to be accepted by the player. */
  privacyVersion: string;
  /** When non-null, the tournament has rules that must also be accepted. */
  rulesVersion: string | null;
  rulesText: string | null;
  rulesUrl: string | null;
}

interface RegistrationFormProps {
  slugOrId: string;
  /** The address the registration carries; null: the form asks for one. */
  contact: { kind: "account" | "portal"; email: string } | null;
  /** Saved; the address the confirmation went to ("" for a change). */
  onDone?: (email: string, waitlistPlace: number | null, player: RegistrationFormValues) => void;
  /** The last place went while the form was filled in. */
  onFull?: () => void;
  onCancel?: () => void;
  /** The form filled in: the account's own details, or the entry being changed. */
  initial?: Partial<EntrantValues>;
  /** An account registers somebody else. */
  forOther?: boolean;
  /** The tournament is full: this entry goes on the waiting list. */
  waitlist?: boolean;
  fees?: FeeSettings;
  currency?: string;
  /** An entry already made is changed: no consents, no address. */
  editing?: { id: string; token?: string };
  /** What the tournament demands (checked again on the server). */
  required?: readonly RegistrationField[];
  inviteToken?: string;
  /** Tournament consent metadata; when omitted the form falls back to a default privacyVersion="1.0". */
  tournament?: TournamentConsentInfo;
  /** School tournament: the club field is "Club / School" and the grade is required (F-B1). */
  schoolTournament?: boolean;
  /** The FIDE list the tournament counts. */
  fideList?: string | null;
  ratingStates?: RatingStates;
  /** The rounds a player may sit out (docs/plans/profile-broadcast-statistics.md, step 4). */
  byes?: ByeOffer;
}

/** The form's own checks beyond the schema: the tournament's required fields, the grade of a school tournament. */
function formSchema(school: boolean, required: readonly RegistrationField[]) {
  return registrationFormSchema.superRefine((player, ctx) => {
    if (school) requireSchoolGrade(player, ctx);
    for (const field of missingFields(player, required)) ctx.addIssue({ code: "custom", path: [FIELD_OF[field]], message: "missing" });
  });
}

export function RegistrationForm({
  slugOrId,
  contact,
  onDone,
  onCancel,
  onFull,
  waitlist = false,
  fees,
  currency = "EUR",
  initial,
  forOther = false,
  editing,
  required = [],
  inviteToken,
  tournament,
  schoolTournament = false,
  fideList,
  ratingStates,
  byes,
}: RegistrationFormProps) {
  const tr = useTranslations("registration");
  const t = useTranslations("publicRegistration");
  const tc = useTranslations("common");
  const tp = useTranslations("player");
  const ta = useTranslations("auth");
  const treg = useTranslations("registration.consents");

  const privacyVersion = tournament?.privacyVersion ?? "1.0";
  const rulesVersion = tournament?.rulesVersion ?? null;
  const requiresRulesAcceptance = !!rulesVersion;

  // Only the year is demanded: ask for no more than that.
  const yearOnly = required.includes("BIRTH_YEAR");

  const [email, setEmail] = useState("");
  const [emailError, setEmailError] = useState(false);
  // The trap field, see the route: people never see it.
  const [website, setWebsite] = useState("");
  // Why the server refused, beside the button: a toast is gone before it is read.
  const [refused, setRefused] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [acceptedRules, setAcceptedRules] = useState(false);
  const [acceptedPrivacy, setAcceptedPrivacy] = useState(false);
  const [photoConsent, setPhotoConsent] = useState(false);
  const [profileConsent, setProfileConsent] = useState(false);
  const [rulesPreview, setRulesPreview] = useState(false);

  const form = useForm<RegistrationFormValues>({
    resolver: zodResolver(formSchema(schoolTournament, required)) as never,
    defaultValues: { ...registrationDefaults, ...initial, ...(yearOnly && initial?.birthDate ? { birthDate: initial.birthDate.slice(0, 4) } : {}) },
  });

  const { register, handleSubmit, control, formState: { errors } } = form;
  const [byeRounds, setByeRounds] = useState<number[]>([]);
  const [birthDate, title] = useWatch({ control, name: ["birthDate", "title"] });

  async function onSubmit(data: RegistrationFormValues) {
    if (!editing && requiresRulesAcceptance && !acceptedRules) {
      toast.error(treg("mustAcceptRules"));
      return;
    }
    if (!editing && !acceptedPrivacy) {
      toast.error(treg("mustAcceptPrivacy"));
      return;
    }
    const address = contact || editing ? null : contactEmail("").safeParse(email.trim());
    setEmailError(address?.success === false);
    if (address?.success === false) return;
    setLoading(true);
    setRefused(null);
    try {
      const base = `/api/public/tournaments/${slugOrId}`;
      const res = editing
        ? await apiFetch<{ waitlistPlace?: number }>(`${base}/registrations/${editing.id}`, { method: "PATCH", body: { action: "update", token: editing.token, player: data }, errorBody: "lenient" })
        : await apiFetch<{ waitlistPlace?: number }>(`${base}/register${inviteToken ? `?invite=${encodeURIComponent(inviteToken)}` : ""}`, {
            method: "POST",
            body: {
              ...data,
              ...(byeRounds.length > 0 ? { byeRounds } : {}),
              ...(address?.success ? { email: address.data } : {}),
              ...(forOther ? { forOther: true } : {}),
              website,
              ...(waitlist ? { joinWaitlist: true } : {}),
              acceptedRulesVersion: requiresRulesAcceptance ? rulesVersion : undefined,
              acceptedPrivacyVersion: privacyVersion,
              photoConsent,
              profileConsent,
            },
            errorBody: "lenient",
          });

      if (!res.ok) {
        setRefused(res.error || t("failed"));
        if (res.status === 409 && !waitlist) onFull?.();
        return;
      }

      const place = res.data?.waitlistPlace ?? null;
      toast.success(editing ? tr("changed") : place ? tr("waitlistPlace", { place }) : t("submitted"));
      onDone?.(contact?.email ?? (address?.success ? address.data : ""), place, data);
    } catch {
      setRefused(t("failed"));
    } finally {
      setLoading(false);
    }
  }

  return (
    <form
      onSubmit={handleSubmit(onSubmit)}
      className="bg-form-card"
      style={{ padding: 24, display: "flex", flexDirection: "column", gap: 22 }}
    >
      {editing && <h4 className="bg-h3" style={{ margin: 0 }}>{tr("editTitle", { name: initial?.name ?? "" })}</h4>}
      {contact && (
        <p data-testid="registration-contact" style={{ margin: 0, fontSize: "0.8125rem", color: "var(--bg-muted)", overflowWrap: "anywhere" }}>
          {tr(contact.kind === "account" ? "contactAccount" : "contactPortal", { email: contact.email })}
          {forOther && <> {tr("forOtherNote")}</>}
        </p>
      )}
      {!contact && !editing && (
        <div className="bg-field">
          <label className="bg-label" htmlFor="registration-email">
            {t("email")} *
          </label>
          <input
            id="registration-email"
            className="bg-input"
            type="email"
            autoComplete="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            aria-describedby="registration-email-note"
            aria-invalid={emailError || undefined}
          />
          {emailError && <small style={{ color: "var(--bg-err)" }}>{t("emailInvalid")}</small>}
          <small id="registration-email-note" style={{ color: "var(--bg-muted)", fontSize: "0.6875rem" }}>
            {tr("emailNote")}
          </small>
        </div>
      )}
      <div aria-hidden="true" style={{ position: "absolute", left: -9999, width: 1, height: 1, overflow: "hidden" }}>
        <input tabIndex={-1} autoComplete="off" name="website" value={website} onChange={(e) => setWebsite(e.target.value)} />
      </div>

      <PlayerDetailsFields form={form} required={required} clubLabel={schoolTournament ? tp("clubOrSchool") : undefined} fideList={fideList} states={ratingStates}>
        {schoolTournament && (
          <div className="bg-field">
            <label className="bg-label" htmlFor="klassenstufe">
              {tp("klassenstufe")}
            </label>
            <input
              id="klassenstufe"
              className="bg-input"
              style={{ maxWidth: 160 }}
              aria-describedby="klassenstufe-help"
              aria-invalid={errors.klassenstufe ? true : undefined}
              {...register("klassenstufe")}
            />
            <small id="klassenstufe-help" style={{ color: "var(--bg-muted)", fontSize: "0.6875rem" }}>
              {t("gradeHelp")}
            </small>
            {errors.klassenstufe && (
              <small style={{ color: "var(--bg-err)" }}>{t("gradeRequired")}</small>
            )}
          </div>
        )}
      </PlayerDetailsFields>

      {byes && !editing && <ByeChoice offer={byes} value={byeRounds} onChange={setByeRounds} />}

      {!editing && (
      <fieldset
        style={{
          border: "1px solid var(--bg-rule)",
          background: "var(--bg-bg2)",
          padding: 16,
          display: "flex",
          flexDirection: "column",
          gap: 12,
        }}
      >
        <legend className="bg-h3" style={{ padding: "0 8px" }}>
          {treg("legalLegend")}
        </legend>

        {requiresRulesAcceptance && (
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            <label
              style={{
                display: "flex",
                alignItems: "flex-start",
                gap: 8,
                fontSize: "0.8125rem",
                lineHeight: 1.5,
              }}
            >
              <input
                type="checkbox"
                checked={acceptedRules}
                onChange={(e) => setAcceptedRules(e.target.checked)}
                aria-required="true"
                aria-label={treg("rulesAcceptLabel")}
                style={{ marginTop: 3 }}
              />
              <span>
                {treg("rulesAccept")}{" "}
                {tournament?.rulesUrl ? (
                  <a
                    href={tournament.rulesUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    style={{
                      color: "var(--bg-accent)",
                      textDecoration: "underline",
                    }}
                  >
                    {treg("rulesView")}
                  </a>
                ) : tournament?.rulesText ? (
                  <button
                    type="button"
                    onClick={() => setRulesPreview(!rulesPreview)}
                    className="bg-btn link"
                  >
                    {rulesPreview ? treg("rulesHide") : treg("rulesView")}
                  </button>
                ) : null}{" "}
                <span style={{ fontSize: "0.6875rem", color: "var(--bg-muted)" }}>
                  (v{rulesVersion})
                </span>
              </span>
            </label>
            {rulesPreview && tournament?.rulesText && (
              <div
                style={{
                  maxHeight: 192,
                  overflowY: "auto",
                  border: "1px solid var(--bg-rule)",
                  background: "var(--bg-surface)",
                  padding: 12,
                  fontSize: "0.75rem",
                  whiteSpace: "pre-wrap",
                }}
              >
                {tournament.rulesText}
              </div>
            )}
          </div>
        )}

        <label
          style={{
            display: "flex",
            alignItems: "flex-start",
            gap: 8,
            fontSize: "0.8125rem",
            lineHeight: 1.5,
          }}
        >
          <input
            type="checkbox"
            checked={acceptedPrivacy}
            onChange={(e) => setAcceptedPrivacy(e.target.checked)}
            aria-required="true"
            aria-label={treg("privacyAcceptLabel")}
            style={{ marginTop: 3 }}
          />
          <span>
            {treg("privacyAccept")}{" "}
            <Link
              href="/datenschutz"
              target="_blank"
              style={{ color: "var(--bg-accent)", textDecoration: "underline" }}
            >
              {treg("privacyView")}
            </Link>{" "}
            <span style={{ fontSize: "0.6875rem", color: "var(--bg-muted)" }}>
              (v{privacyVersion})
            </span>
          </span>
        </label>

        <label
          style={{
            display: "flex",
            alignItems: "flex-start",
            gap: 8,
            fontSize: "0.8125rem",
            lineHeight: 1.5,
          }}
        >
          <input
            type="checkbox"
            checked={photoConsent}
            onChange={(e) => setPhotoConsent(e.target.checked)}
            aria-label={treg("photoConsentLabel")}
            style={{ marginTop: 3 }}
          />
          <span>{treg("photoConsent")}</span>
        </label>

        <label
          style={{
            display: "flex",
            alignItems: "flex-start",
            gap: 8,
            fontSize: "0.8125rem",
            lineHeight: 1.5,
          }}
        >
          <input
            type="checkbox"
            checked={profileConsent}
            onChange={(e) => setProfileConsent(e.target.checked)}
            aria-label={treg("profileConsentLabel")}
            style={{ marginTop: 3 }}
          />
          <span>{treg("profileConsent")}</span>
        </label>
      </fieldset>
      )}

      {fees && !editing && <FeePreview fees={fees} currency={currency} players={[{ birthDate, title }]} />}
      {refused && (
        <p role="alert" data-testid="registration-refused" style={{ margin: 0, fontSize: "0.8125rem", color: "var(--bg-err)" }}>
          {refused}
        </p>
      )}
      <button
        type="submit"
        className="bg-btn acc lg"
        disabled={loading || (!editing && ((requiresRulesAcceptance && !acceptedRules) || !acceptedPrivacy))}
        style={{ width: "100%" }}
      >
        {loading ? t("submitting") : editing ? tr("saveChanges") : waitlist ? tr("joinWaitlist") : ta("register")}
      </button>
      {onCancel && (
        <button type="button" className="bg-btn ghost" onClick={onCancel}>
          {tc("cancel")}
        </button>
      )}
    </form>
  );
}
