import { describe, expect, it } from "vitest";
import { PDFDocument } from "pdf-lib";
import { signsMissing } from "@/lib/pdf/document";
import { announcementContent } from "../content";
import { announcementFacts, changedSince, factMarks, missingFacts, type AnnouncementRow } from "../facts";
import { ANNOUNCEMENT_LOCALES, announcementOptionsSchema, isPdf, readAnnouncementOptions } from "../options";
import { announcementPdf } from "../pdf";

const bare = {
  id: "t1", name: "Sommer-Open", publicSlug: "sommer-open", type: "SWISS", isMatch: false, organizer: null, organizerAddress: null, postalCode: null, location: null, dateFrom: null, dateTo: null,
  rounds: 5, koTotalRounds: null, timeControl: null, timeControlType: "RAPID", matchSections: null, encounterSections: null, roundPhases: null, ratedFide: false, ratedNational: false, fideRatingType: "RAPID",
  entryFeeAmount: null, entryFeeTiers: null, prizeCurrency: "EUR", registrationOpen: false, isInviteOnly: false, registrationDeadline: null, registrationMaxPlayers: null,
  byeRules: null, pointsForRequestedBye: 0.5, byeRequestCutoffHours: 24, accommodations: null, director: null, chiefArbiter: null, email: null, website: null,
  roundSchedules: [], tiebreakConfigs: [], prizeConfigs: [], categoryConfigs: [],
} as unknown as AnnouncementRow;
const full = {
  ...bare,
  organizer: "SK Musterstadt", organizerAddress: "Weg 1\n12345 Musterstadt", location: "Musterstadt, Rathaus", dateFrom: new Date("2027-06-12"), dateTo: new Date("2027-06-13"),
  timeControl: "15+10", ratedFide: true, ratedNational: true, entryFeeAmount: 15, registrationOpen: true, registrationDeadline: new Date("2027-06-10T18:00:00Z"), registrationMaxPlayers: 60,
  roundSchedules: [1, 2, 3, 4, 5].map((n) => ({ roundNumber: n, dateTime: new Date(`2027-06-12T0${n + 4}:00:00Z`), graceMinutes: 30 })),
  tiebreakConfigs: [{ tiebreakType: "BUCHHOLZ" }, { tiebreakType: "SONNEBORN_BERGER" }],
  prizeConfigs: [{ place: 1, amount: 200 }], categoryConfigs: [{ name: "U14", prizeAmounts: [50, 30] }], email: "info@example.org",
} as unknown as AnnouncementRow;
const options = { ...readAnnouncementOptions(null, "de"), texts: [{ title: "Verpflegung", text: "Kuchen vor Ort." }] };

describe("announcement", () => {
  it("lists what nobody entered, and invents nothing", async () => {
    expect(missingFacts(bare)).toEqual(["organizer", "venue", "dates", "schedule", "timeControl", "grace", "tiebreaks", "fee", "prizes", "registration", "capacity", "contact"]);
    expect((await announcementContent(bare, options)).sections.map((s) => s.key)).toEqual(["mode", "rated", "byes"]);
    expect(missingFacts({ ...full, roundSchedules: full.roundSchedules.slice(1) })).toContain("scheduleIncomplete");
  });

  it("a knockout misses no tiebreaks and has no number of rounds to state", () => {
    const ko = { ...bare, type: "KNOCKOUT" } as AnnouncementRow;
    expect(missingFacts(ko)).not.toContain("tiebreaks");
    expect(announcementFacts(ko)).toMatchObject({ mode: { rounds: null }, byes: null });
  });

  it("leaves hidden sections out and keeps the order", async () => {
    const content = await announcementContent(full, { ...options, hidden: ["prizes", "byes"] });
    expect(content.sections.map((s) => s.key)).toEqual(["organizer", "venue", "dates", "schedule", "mode", "timeControl", "grace", "tiebreaks", "rated", "fee", "registration", "capacity", "contact"]);
    expect(content.sections.find((s) => s.key === "organizer")!.lines).toEqual(["SK Musterstadt", "Weg 1", "12345 Musterstadt"]);
    expect(content.qr!.url).toMatch(/\/public\/tournaments\/sommer-open\/register$/);
  });

  it("has no QR code while the registration is closed", async () => {
    expect((await announcementContent({ ...full, registrationOpen: false }, options)).qr).toBeNull();
  });

  it("names the sections that changed since; hidden ones do not count", () => {
    const then = factMarks(full, options, null);
    expect(changedSince(then, factMarks(full, options, null))).toEqual({ facts: [], options: false });
    const later = { ...full, name: "Herbst-Open", entryFeeAmount: 20 } as unknown as AnnouncementRow;
    expect(changedSince(then, factMarks(later, options, null))).toEqual({ facts: ["name", "fee"], options: false });
    const hidden = { ...options, hidden: ["fee" as const] };
    expect(changedSince(factMarks(full, hidden, null), factMarks(later, hidden, null)).facts).toEqual(["name"]);
    expect(changedSince(then, factMarks(full, { ...options, intro: "Hallo" }, null))).toEqual({ facts: [], options: true });
  });

  it("makes a PDF of several pages when the text is long", async () => {
    const long = { ...options, intro: "x".repeat(300), texts: Array.from({ length: 6 }, (_, i) => ({ title: `Teil ${i}`, text: "Ein Satz mit Umlauten äöüß. ".repeat(120) })) };
    const bytes = await announcementPdf(await announcementContent(full, long), null);
    expect(isPdf(bytes)).toBe(true);
    expect((await PDFDocument.load(bytes)).getPageCount()).toBeGreaterThan(2);
  });

  it.each([...ANNOUNCEMENT_LOCALES])("has every letter of %s", async (locale) => {
    const content = await announcementContent(full, { ...options, locale });
    expect(signsMissing([content.heading, ...content.sections.flatMap((x) => [x.heading, ...x.lines])].join(""))).toEqual([]);
    expect(isPdf(await announcementPdf(content, null))).toBe(true);
  });

  it("knows a PDF by its content", () => {
    const of = (text: string) => new TextEncoder().encode(text);
    expect(isPdf(of("%PDF-1.7\n…\n%%EOF"))).toBe(true);
    expect(isPdf(of("<html>%PDF</html>"))).toBe(false);
    expect(isPdf(of("%PDF-1.7 cut off"))).toBe(false);
  });

  it("refuses a language without letters in the font and unknown sections", () => {
    expect(announcementOptionsSchema.safeParse({ ...options, locale: "ja" }).success).toBe(false);
    expect(announcementOptionsSchema.safeParse({ ...options, hidden: ["secret"] }).success).toBe(false);
    expect(readAnnouncementOptions({ broken: true }, "ar").locale).toBe("en");
  });
});
