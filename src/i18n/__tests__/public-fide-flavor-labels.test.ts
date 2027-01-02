import { describe, it, expect } from "vitest";
import { createTranslator } from "use-intl/core";
import en from "../../../messages/en.json";
import de from "../../../messages/de.json";

// Follow-up to commit 0abd8bb (arbiter-side sortingDisplay flavour labels).
// These keys spell out the FIDE rating type on PUBLIC + KIOSK surfaces so
// spectators reading a Blitz tournament's standings/players/crosstable can
// see at a glance that the Elo column reflects Blitz Elo — not Standard.

const KEY_EXPECTATIONS = {
  // Hero-band pill on every public tournament page. Only shown when ratedFide=true.
  fideRatedBadge: {
    FIDE_STANDARD: { de: "Standard", en: "Standard" },
    FIDE_RAPID: { de: "Rapid", en: "Rapid" },
    FIDE_BLITZ: { de: "Blitz", en: "Blitz" },
  },
  // The list's own name over every rating column (docs/plans/profile-broadcast-statistics.md, 3.2).
  ratingHeaderFide: {
    FIDE_STANDARD: { de: "FIDE Standard", en: "FIDE Standard" },
    FIDE_RAPID: { de: "FIDE Rapid", en: "FIDE Rapid" },
    FIDE_BLITZ: { de: "FIDE Blitz", en: "FIDE Blitz" },
  },
  ratingHeaderShortFide: {
    FIDE_STANDARD: { de: "FIDE Standard", en: "FIDE Standard" },
    FIDE_RAPID: { de: "FIDE Rapid", en: "FIDE Rapid" },
    FIDE_BLITZ: { de: "FIDE Blitz", en: "FIDE Blitz" },
  },
  avgRatingHeaderShortFide: {
    FIDE_STANDARD: { de: "Ø FIDE Standard", en: "Ø FIDE Standard" },
    FIDE_RAPID: { de: "Ø FIDE Rapid", en: "Ø FIDE Rapid" },
    FIDE_BLITZ: { de: "Ø FIDE Blitz", en: "Ø FIDE Blitz" },
  },
  intRatingHeaderFide: {
    FIDE_STANDARD: { de: "FIDE Standard", en: "FIDE Standard" },
    FIDE_RAPID: { de: "FIDE Rapid", en: "FIDE Rapid" },
    FIDE_BLITZ: { de: "FIDE Blitz", en: "FIDE Blitz" },
  },
} as const;

// The "other" branch covers non-FIDE tournaments — the existing generic label
// must survive unchanged so we don't regress non-FIDE screens.
const NON_FIDE_FALLBACK = {
  ratingHeaderFide: { de: "Wertung", en: "Rating" },
  ratingHeaderShortFide: { de: "Wtg", en: "Rtg" },
  avgRatingHeaderShortFide: { de: "Ø Wtg", en: "Ø Rtg" },
  intRatingHeaderFide: { de: "FIDE Standard", en: "FIDE Standard" },
};

function translatorFor(locale: "de" | "en") {
  const messages = locale === "de" ? de : en;
  return createTranslator({ locale, namespace: "tournament", messages });
}

describe("tournament-scoped FIDE-aware labels (public + kiosk)", () => {
  for (const locale of ["de", "en"] as const) {
    describe(`${locale}.json`, () => {
      // The keys under test are built dynamically from KEY_EXPECTATIONS, so
      // widen the translator to a string-keyed signature (next-intl otherwise
      // demands a literal NamespacedMessageKey).
      const t = translatorFor(locale) as unknown as (
        key: string,
        values?: Record<string, unknown>,
      ) => string;

      for (const [key, perFlavour] of Object.entries(KEY_EXPECTATIONS)) {
        for (const [fideType, expected] of Object.entries(perFlavour)) {
          it(`${key} with fideType=${fideType} contains "${expected[locale]}"`, () => {
            const label = t(key, { fideType });
            expect(label).toContain(expected[locale]);
          });
        }
      }

      it("non-FIDE tournaments (fideType=NONE) get the generic fallback", () => {
        for (const [key, expected] of Object.entries(NON_FIDE_FALLBACK)) {
          const label = t(key, { fideType: "NONE" });
          expect(label, `${key} fallback`).toBe(expected[locale]);
        }
      });

      it("each FIDE flavour produces a distinct label per header key", () => {
        for (const key of Object.keys(KEY_EXPECTATIONS)) {
          const variants = new Set(
            ["FIDE_STANDARD", "FIDE_RAPID", "FIDE_BLITZ"].map((f) =>
              t(key, { fideType: f }),
            ),
          );
          expect(
            variants.size,
            `${key} renders identically across FIDE flavours — ICU select missing?`,
          ).toBe(3);
        }
      });
    });
  }
});
