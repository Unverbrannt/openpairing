/** The published file, the choices and the logo of a tournament's announcement. */
import { randomUUID } from "node:crypto";
import { PDFDocument } from "pdf-lib";
import sharp from "sharp";
import type { Prisma, TournamentAnnouncement } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { mainIdOf } from "@/lib/follow-up/links";
import { getStorage, tournamentImagePrefix } from "@/lib/storage";
import { sniffImageMime } from "@/lib/validations/tournament-image";
import { announcementContent } from "./content";
import { changedSince, factMarks, loadAnnouncementRow, missingFacts } from "./facts";
import { isPdf, readAnnouncementOptions, type AnnouncementOptions } from "./options";
import { announcementPdf } from "./pdf";

const keyOf = (id: string, kind: string, ending: string) => `${tournamentImagePrefix(id)}announcement/${kind}-${randomUUID()}.${ending}`;
const drop = (key: string | null | undefined) => (key ? getStorage().delete(key).catch(() => {}) : undefined);
const find = (tournamentId: string) => db.tournamentAnnouncement.findUnique({ where: { tournamentId } });

async function save(tournamentId: string, data: Omit<Prisma.TournamentAnnouncementUncheckedCreateInput, "tournamentId">): Promise<TournamentAnnouncement> {
  return db.tournamentAnnouncement.upsert({ where: { tournamentId }, create: { tournamentId, ...data }, update: data });
}

const file = (row: TournamentAnnouncement | null) => (row?.storageKey && row.publishedAt ? { source: row.source!, fileName: row.fileName ?? "", sizeBytes: row.sizeBytes ?? 0, publishedAt: row.publishedAt.toISOString() } : null);

/** What the arbiter's page shows. */
export async function announcementState(tournamentId: string, locale: string) {
  const [row, tournament] = await Promise.all([find(tournamentId), loadAnnouncementRow(tournamentId)]);
  const options = readAnnouncementOptions(row?.options, locale);
  const changed = row?.storageKey && row.source === "GENERATED" ? changedSince(row.facts, factMarks(tournament, options, row.logoKey)) : { facts: [], options: false };
  return { options, hasLogo: !!row?.logoKey, file: file(row), missing: missingFacts(tournament), changed };
}
export type AnnouncementState = Awaited<ReturnType<typeof announcementState>>;

export const saveAnnouncementOptions = (tournamentId: string, options: AnnouncementOptions) => save(tournamentId, { options });

/** The document as it would be published now; nothing is stored. */
export async function buildAnnouncement(tournamentId: string, locale: string) {
  const [row, tournament] = await Promise.all([find(tournamentId), loadAnnouncementRow(tournamentId)]);
  const options = readAnnouncementOptions(row?.options, locale);
  const logo = options.logo && row?.logoKey ? await getStorage().get(row.logoKey) : null;
  const content = await announcementContent(tournament, options);
  return { bytes: await announcementPdf(content, logo?.body ?? null), marks: factMarks(tournament, options, row?.logoKey ?? null), options, fileName: `${content.heading} ${content.title}.pdf` };
}

async function replaceFile(tournamentId: string, bytes: Uint8Array, data: { source: "UPLOAD" | "GENERATED"; fileName: string; facts?: Prisma.InputJsonValue; options?: Prisma.InputJsonValue }) {
  const before = await find(tournamentId);
  const storageKey = keyOf(tournamentId, "file", "pdf");
  await getStorage().put(storageKey, Buffer.from(bytes), "application/pdf");
  try {
    await save(tournamentId, { ...data, storageKey, sizeBytes: bytes.length, publishedAt: new Date() });
  } catch (e) {
    await drop(storageKey);
    throw e;
  }
  await drop(before?.storageKey);
}

export async function publishAnnouncement(tournamentId: string, locale: string) {
  const made = await buildAnnouncement(tournamentId, locale);
  await replaceFile(tournamentId, made.bytes, { source: "GENERATED", fileName: made.fileName, facts: made.marks, options: made.options });
}

export type UploadRefusal = "notPdf" | "notImage";

/** A PDF by its content; one that no reader could open is refused. */
export async function uploadAnnouncement(tournamentId: string, bytes: Uint8Array, fileName: string): Promise<UploadRefusal | null> {
  if (!isPdf(bytes)) return "notPdf";
  try {
    await PDFDocument.load(bytes, { ignoreEncryption: true, updateMetadata: false });
  } catch {
    return "notPdf";
  }
  await replaceFile(tournamentId, bytes, { source: "UPLOAD", fileName: fileName.replace(/[\\/\p{Cc}]/gu, "").slice(-200) || "announcement.pdf" });
  return null;
}

export async function uploadAnnouncementLogo(tournamentId: string, bytes: Uint8Array): Promise<UploadRefusal | null> {
  if (!sniffImageMime(bytes)) return "notImage";
  let png: Buffer;
  try {
    png = await sharp(bytes).rotate().resize({ width: 900, height: 600, fit: "inside", withoutEnlargement: true }).png().toBuffer();
  } catch {
    return "notImage";
  }
  const before = await find(tournamentId);
  const logoKey = keyOf(tournamentId, "logo", "png");
  await getStorage().put(logoKey, png, "image/png");
  await save(tournamentId, { logoKey });
  await drop(before?.logoKey);
  return null;
}

/** Takes the file (or the logo) away; the choices stay. */
export async function removeAnnouncement(tournamentId: string, what: "file" | "logo"): Promise<void> {
  const row = await find(tournamentId);
  if (!row) return;
  await save(tournamentId, what === "logo" ? { logoKey: null } : { storageKey: null, source: null, fileName: null, sizeBytes: null, publishedAt: null });
  await drop(what === "logo" ? row.logoKey : row.storageKey);
}

/** The published announcement; a further stage shows that of the whole tournament. */
export async function publishedAnnouncement(tournamentId: string) {
  const own = await find(tournamentId);
  if (own?.storageKey) return own;
  const main = await mainIdOf(tournamentId);
  const row = main === tournamentId ? null : await find(main);
  return row?.storageKey ? row : null;
}
