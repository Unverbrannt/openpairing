"use client";

import { useCallback, type ReactNode } from "react";
import { useTranslations } from "next-intl";
import type { FieldErrors, UseFormRegister, UseFormReturn, UseFormSetValue } from "react-hook-form";
import { useFormat } from "@/i18n/use-format";
import type { PlayerDetails, RatingState, RatingStates } from "@/lib/player-details/fields";
import { FIDE_LIST_NAME, fideListOf } from "@/lib/rating-lists/used-rating";
import { FIELD_OF, type RegistrationField } from "@/lib/registration/requirements";
import { DsbProfileSearch } from "./dsb-profile-search";

const titles = ["GM", "IM", "FM", "CM", "WGM", "WIM", "WFM", "WCM"];

interface PlayerDetailsFieldsProps<V extends PlayerDetails> {
  form: UseFormReturn<V>;
  /** What the tournament demands. */
  required?: readonly RegistrationField[];
  /** The club field's name, when it is not "Club". */
  clubLabel?: string;
  /** The FIDE list the rating is from. */
  fideList?: string | null;
  /** How old the lists are the ratings come from. */
  states?: RatingStates;
  children?: ReactNode;
}

/** The player's details with the search for the DSB profile: the same in the profile and in every registration. */
export function PlayerDetailsFields<V extends PlayerDetails>({ form, required = [], clubLabel, fideList, states, children }: PlayerDetailsFieldsProps<V>) {
  const t = useTranslations("publicRegistration");
  const tc = useTranslations("common");
  const tp = useTranslations("player");
  // The fields here are those of `PlayerDetails`, whatever else the form has.
  const register = form.register as unknown as UseFormRegister<PlayerDetails>;
  const setValue = form.setValue as unknown as UseFormSetValue<PlayerDetails>;
  const errors = form.formState.errors as FieldErrors<PlayerDetails>;
  // Only the year is demanded: ask for no more than that.
  const yearOnly = required.includes("BIRTH_YEAR");

  /** A field's name with its mark, and its message when it is missing. */
  const mark = (field: RegistrationField) => (required.includes(field) ? " *" : "");
  const missing = (field: RegistrationField) =>
    errors[FIELD_OF[field] as keyof PlayerDetails] && <small style={{ color: "var(--bg-err)" }}>{t("fieldMissing", { field: t(`fields.${field}`) })}</small>;

  const applySearchData = useCallback(
    (data: Partial<PlayerDetails>) => {
      for (const [key, value] of Object.entries(data)) {
        if (value !== undefined) {
          const year = yearOnly && key === "birthDate" ? String(value).slice(0, 4) : value;
          setValue(key as keyof PlayerDetails, year as never, {
            shouldValidate: true,
          });
        }
      }
    },
    [setValue, yearOnly],
  );

  return (
    <>
      {/* DSB Profile Lookup */}
      <DsbProfileSearch onSelect={applySearchData} />

      <fieldset
        style={{
          border: 0,
          padding: 0,
          margin: 0,
          display: "flex",
          flexDirection: "column",
          gap: 14,
        }}
      >
        <legend className="bg-h3 acc" style={{ marginBottom: 4 }}>
          {t("playerDetails")}
        </legend>

        <div className="bg-field">
          <label className="bg-label" htmlFor="name">
            {t("nameRequired")}
          </label>
          <input
            id="name"
            className="bg-input"
            {...register("name")}
            placeholder={t("fullName")}
          />
          {errors.name && (
            <small style={{ color: "var(--bg-err)" }}>{t("nameMissing")}</small>
          )}
        </div>

        <div className="bg-grid-2">
          <div className="bg-field">
            <label className="bg-label" htmlFor="title">
              {tc("title")}
            </label>
            <select
              id="title"
              className="bg-select"
              {...register("title", { setValueAs: (v) => v || undefined })}
            >
              <option value="">{t("noTitle")}</option>
              {titles
                .filter((title) => title)
                .map((title) => (
                  <option key={title} value={title}>
                    {title}
                  </option>
                ))}
            </select>
          </div>

          <div className="bg-field">
            <label className="bg-label" htmlFor="federation">
              {tc("federation")}{mark("FEDERATION")}
            </label>
            <input
              id="federation"
              className="bg-input"
              {...register("federation")}
              placeholder={t("fedPlaceholder")}
            />
            {missing("FEDERATION")}
          </div>
        </div>

        <div className="bg-grid-2">
          <div className="bg-field">
            <label className="bg-label" htmlFor="ratingNational">
              {t("nationalRating")}
            </label>
            <input
              id="ratingNational"
              className="bg-input"
              type="number"
              {...register("ratingNational", { valueAsNumber: true })}
            />
            <ListState state={states?.national} />
          </div>
          <div className="bg-field">
            <label className="bg-label" htmlFor="ratingInternational">
              {FIDE_LIST_NAME[fideListOf(fideList)]}
            </label>
            <input
              id="ratingInternational"
              className="bg-input"
              type="number"
              {...register("ratingInternational", { valueAsNumber: true })}
            />
            <ListState state={states?.fide} />
          </div>
        </div>

        <div className="bg-grid-2">
          <div className="bg-field">
            <label className="bg-label" htmlFor="fideId">
              {t("fideId")}{mark("FIDE_ID")}
            </label>
            <input
              id="fideId"
              className="bg-input"
              inputMode="numeric"
              {...register("fideId")}
            />
            {missing("FIDE_ID")}
          </div>
          <div className="bg-field">
            <label className="bg-label" htmlFor="nationalId">
              {t("nationalId")}
            </label>
            <input
              id="nationalId"
              className="bg-input"
              {...register("nationalId")}
            />
          </div>
        </div>

        <div className="bg-grid-2">
          <div className="bg-field">
            <label className="bg-label" htmlFor="birthDate">
              {yearOnly ? `${t("birthYear")} *` : t("dateOfBirth")}
            </label>
            <input
              id="birthDate"
              className="bg-input"
              {...(yearOnly ? { inputMode: "numeric" as const, maxLength: 4 } : { type: "date" })}
              {...register("birthDate")}
            />
            {missing("BIRTH_YEAR")}
          </div>
          <div className="bg-field">
            <label className="bg-label" htmlFor="sex">
              {tp("sex")}
            </label>
            <select
              id="sex"
              className="bg-select"
              {...register("sex", { setValueAs: (v) => v || undefined })}
            >
              <option value="">{t("notSpecified")}</option>
              <option value="M">{t("male")}</option>
              <option value="F">{t("female")}</option>
            </select>
          </div>
        </div>

        <div className="bg-field">
          <label className="bg-label" htmlFor="club">
            {clubLabel ?? tc("club")}{mark("CLUB")}
          </label>
          <input
            id="club"
            className="bg-input"
            {...register("club")}
            placeholder={t("clubName")}
          />
          {missing("CLUB")}
        </div>

        {children}
      </fieldset>
    </>
  );
}

/** "DWZ list, as of 1 December 2026": only beside a number a list gave. */
function ListState({ state }: { state: RatingState | null | undefined }) {
  const t = useTranslations("playerDetails");
  const format = useFormat();
  if (!state) return null;
  const date = /^\d{4}-\d{2}-\d{2}$/.test(state.asOf) ? format.date(new Date(state.asOf)) : state.asOf;
  return (
    <small data-testid="rating-state" style={{ color: "var(--bg-muted)", fontSize: "0.6875rem" }}>
      {t("listState", { list: state.list === "DWZ" ? "DWZ" : FIDE_LIST_NAME[state.list], date })}
    </small>
  );
}
