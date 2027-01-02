import { beforeEach, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({ ratingList: { findFirst: vi.fn() }, ratingListEntry: { findFirst: vi.fn(), findMany: vi.fn() } }));
vi.mock("@/lib/db", () => ({ db }));

import { withCurrentRatings } from "../store";

const max = { name: "Max", nationalId: "10212345", fideId: "4600", ratingNational: 1700, ratingInternational: 1800 };
const at = new Date("2026-12-01T10:00:00Z");

beforeEach(() => {
  vi.clearAllMocks();
  db.ratingList.findFirst.mockImplementation(async ({ where }: { where: { type: string } }) => (where.type === "FIDE_BLITZ" ? null : { id: where.type, importedAt: at, validityPeriod: null }));
  db.ratingListEntry.findFirst.mockResolvedValue({ rating: 1742, dwzIndex: 31 });
  db.ratingListEntry.findMany.mockResolvedValue([
    { ratingListId: "FIDE_STANDARD", fideId: "4600", rating: 1900 },
    { ratingListId: "FIDE_RAPID", fideId: "4600", rating: 1850 },
  ]);
});

it("takes the lists' numbers and says how old they are", async () => {
  expect(await withCurrentRatings(max, "FIDE_RAPID")).toEqual({
    details: { ...max, ratingNational: 1742, dwzIndex: 31, ratingInternational: 1850 },
    states: { national: { list: "DWZ", asOf: "2026-12-01" }, fide: { list: "FIDE_RAPID", asOf: "2026-12-01" } },
  });
});

it("falls back to the standard list where the tournament's has nobody", async () => {
  const { details, states } = await withCurrentRatings(max, "FIDE_BLITZ");
  expect(states.fide!.list).not.toBe("FIDE_BLITZ");
  expect([1900, 1850]).toContain(details.ratingInternational);
});

it("keeps the stored numbers when the lists do not answer", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  db.ratingList.findFirst.mockRejectedValue(new Error("down"));
  expect(await withCurrentRatings(max, "FIDE_RAPID")).toEqual({ details: max, states: { national: null, fide: null } });
});

it("asks nothing for somebody without a number", async () => {
  expect((await withCurrentRatings({ name: "Max", ratingNational: 0, ratingInternational: 0 }, null)).states).toEqual({ national: null, fide: null });
  expect(db.ratingList.findFirst).not.toHaveBeenCalled();
});
