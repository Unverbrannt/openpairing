/** What the arbiter chooses for a generated announcement (docs/plans/profile-broadcast-statistics.md, step 5). Pure, client-safe. */
import { z } from "zod";
import { locales, type Locale } from "@/i18n/config";

/** In the order of the document. */
export const ANNOUNCEMENT_SECTIONS = ["organizer", "venue", "dates", "schedule", "mode", "timeControl", "grace", "tiebreaks", "rated", "fee", "prizes", "registration", "capacity", "byes", "accommodations", "contact"] as const;
export type AnnouncementSection = (typeof ANNOUNCEMENT_SECTIONS)[number];

/** Languages whose letters the PDF font has. */
const NO_LETTERS: readonly string[] = ["ar", "hy", "ja", "zh"];
export const ANNOUNCEMENT_LOCALES: readonly Locale[] = locales.filter((l) => !NO_LETTERS.includes(l));

export const MAX_ANNOUNCEMENT_BYTES = 8 * 1024 * 1024;

export const announcementOptionsSchema = z.object({
  locale: z.string().refine((l) => (ANNOUNCEMENT_LOCALES as readonly string[]).includes(l)),
  hidden: z.array(z.enum(ANNOUNCEMENT_SECTIONS)).max(ANNOUNCEMENT_SECTIONS.length),
  intro: z.string().trim().max(3000),
  texts: z.array(z.object({ title: z.string().trim().min(1).max(120), text: z.string().trim().min(1).max(5000) })).max(10),
  logo: z.boolean(),
  qr: z.boolean(),
});
export type AnnouncementOptions = z.infer<typeof announcementOptionsSchema>;

export function readAnnouncementOptions(stored: unknown, locale: string): AnnouncementOptions {
  const own = announcementOptionsSchema.safeParse(stored);
  if (own.success) return own.data;
  return { locale: (ANNOUNCEMENT_LOCALES as readonly string[]).includes(locale) ? locale : "en", hidden: [], intro: "", texts: [], logo: true, qr: true };
}

/** A PDF by its content, whatever its name says. */
export function isPdf(bytes: Uint8Array): boolean {
  const text = (from: number, to?: number) => String.fromCharCode(...bytes.subarray(from, to));
  return text(0, 1024).includes("%PDF-") && text(Math.max(0, bytes.length - 2048)).includes("%%EOF");
}
