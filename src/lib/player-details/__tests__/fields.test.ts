import { describe, expect, it } from "vitest";
import { changedFields, detailsIn, mergedDetails, readPlayerDetails } from "../fields";

const saved = { name: "Muster, Max", ratingNational: 1700, ratingInternational: 0, birthDate: "1990-05-04", club: "SK Test" };

describe("changedFields", () => {
  it("finds what differs and takes empty for empty", () => {
    expect(changedFields(saved, { ...saved, title: "", ratingInternational: 0 })).toEqual([]);
    expect(changedFields(saved, { ...saved, club: "SV Neu", ratingNational: 1750 })).toEqual(["ratingNational", "club"]);
    expect(changedFields(null, saved)).toContain("name");
  });
  it("takes the birth year of the saved date for no change", () => {
    expect(changedFields(saved, { ...saved, birthDate: "1990" })).toEqual([]);
    expect(changedFields(saved, { ...saved, birthDate: "1991" })).toEqual(["birthDate"]);
  });
});

it("keeps the full birth date when a form asked for the year", () => {
  expect(mergedDetails(saved, { club: "SV Neu", birthDate: "1990" })).toMatchObject({ club: "SV Neu", birthDate: "1990-05-04", name: "Muster, Max" });
});

it("takes no consent over from a registration", () => {
  const form = { ...saved, photoConsent: true, profileConsent: true, acceptedPrivacyVersion: "1.0" };
  expect(detailsIn(form)).toEqual({ name: "Muster, Max", ratingNational: 1700, ratingInternational: 0, birthDate: "1990-05-04", club: "SK Test" });
});

it("reads only what is details", () => {
  expect(readPlayerDetails(null)).toBeNull();
  expect(readPlayerDetails({ name: "" })).toBeNull();
  expect(readPlayerDetails(saved)).toEqual(saved);
});
