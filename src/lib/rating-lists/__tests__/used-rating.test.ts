import { describe, expect, it } from "vitest";
import { formatLists, listOfRating, pickFideRating, usedRatings, type RatedPlayer } from "../used-rating";
import { formatsOf } from "../formats-of";

const player = (id: string, nat: number, int: number, fideRatings?: unknown): RatedPlayer => ({ id, name: id, ratingNational: nat, ratingInternational: int, fideRatings });
const noted = (used: string, ratings: object) => ({ fideId: "1", used, ratings });

describe("usedRatings", () => {
  it("names the column after the list and marks a number from another one", () => {
    const used = usedRatings(
      [
        player("a", 0, 1900, noted("FIDE_RAPID", { FIDE_RAPID: 1900, FIDE_STANDARD: 2000 })),
        player("b", 0, 1850, noted("FIDE_STANDARD", { FIDE_STANDARD: 1850 })),
        player("c", 1700, 0),
        player("d", 0, 0),
      ],
      { sortingDisplay: "INT_THEN_NAT_RATING", fideRatingType: "FIDE_RAPID" },
    );
    expect(used.head).toBe("FIDE_RAPID");
    expect(["a", "b", "c", "d"].map(used.mark)).toEqual([null, "FIDE_STANDARD", "NATIONAL", null]);
    expect(used.fideMark("b")).toBe("FIDE_STANDARD");
    expect(used.others).toEqual(["b (FIDE Standard)", "c (National)"]);
  });

  it("names it after what it really holds when everyone is from one list", () => {
    const settings = { sortingDisplay: "NAT_THEN_INT_RATING" as const, fideRatingType: "FIDE_RAPID" };
    expect(usedRatings([player("a", 1700, 1900)], settings).head).toBe("NATIONAL");
    expect(usedRatings([player("a", 0, 1900)], settings).head).toBe("FIDE_RAPID");
    expect(usedRatings([player("a", 0, 0)], settings).head).toBeNull();
  });

  it("gives each format its own number", () => {
    const used = usedRatings([player("a", 0, 1900, noted("FIDE_STANDARD", { FIDE_STANDARD: 1900, FIDE_BLITZ: 1800 })), player("b", 0, 1500)], {
      sortingDisplay: "INT_THEN_NAT_RATING",
      fideRatingType: "FIDE_STANDARD",
      formats: ["STANDARD", "BLITZ", "BLITZ"],
    });
    expect(used.formats).toEqual(["FIDE_STANDARD", "FIDE_BLITZ"]);
    expect(used.listRating("a", "FIDE_BLITZ")).toBe(1800);
    expect(used.listRating("b", "FIDE_STANDARD")).toBe(1500);
    expect(used.listRating("b", "FIDE_BLITZ")).toBe(0);
  });
});

describe("the lists", () => {
  it("takes the tournament's list first, then the replacement", () => {
    expect(pickFideRating({ FIDE_STANDARD: 2000, FIDE_RAPID: 1900 }, "FIDE_RAPID")).toEqual({ value: 1900, from: "FIDE_RAPID" });
    expect(pickFideRating({ FIDE_STANDARD: 2000 }, "FIDE_RAPID")).toEqual({ value: 2000, from: "FIDE_STANDARD" });
    expect(pickFideRating({}, "FIDE_RAPID")).toBeNull();
    expect(listOfRating({ FIDE_STANDARD: 2000 }, 2000, "FIDE_RAPID")).toBe("FIDE_STANDARD");
    expect(listOfRating({ FIDE_STANDARD: 2000 }, 0, "FIDE_RAPID")).toBeNull();
  });
  it("has no extra columns with one format", () => {
    expect(formatLists(["RAPID", "RAPID", null])).toEqual([]);
    expect(formatsOf(null)).toEqual([]);
  });
});
