import { NextResponse } from "next/server";
import { getLocale, getTranslations } from "next-intl/server";
import { announcementOptionsSchema, MAX_ANNOUNCEMENT_BYTES } from "@/lib/announcement/options";
import { announcementState, removeAnnouncement, saveAnnouncementOptions, uploadAnnouncement, uploadAnnouncementLogo } from "@/lib/announcement/store";
import { authed, parseBody, pass, readForm, route } from "@/lib/api/route";
import { userActor } from "@/lib/audit/actor";
import { logAudit } from "@/lib/audit/log";
import { requireConfigPermission, requireTournamentAccess } from "@/lib/auth-helpers";
import { clientIp } from "@/lib/legacy-archive/rate-limit";
import { consumeRateLimit } from "@/lib/rate-limit";
import { MAX_IMAGE_BYTES } from "@/lib/validations/tournament-image";

type Params = { id: string };
const PATH = "/api/tournaments/[id]/announcement";

async function guard(id: string) {
  const { permission, session } = authed(await requireTournamentAccess(id));
  pass(await requireConfigPermission(permission));
  return session;
}

const audit = (id: string, session: Parameters<typeof userActor>[0], action: string) =>
  logAudit({ tournamentId: id, actor: userActor(session), type: "TOURNAMENT_SETTINGS_UPDATED", entity: { type: "Tournament", id }, meta: { announcement: action } });

const refuse = async (key: "tooLarge" | "notPdf" | "imageTooLarge" | "notImage" | "noFile" | "tooMany", status: number) => {
  const t = await getTranslations("apiError");
  const error = { tooLarge: () => t("announcementTooLarge"), notPdf: () => t("announcementNotPdf"), imageTooLarge: () => t("imageTooLarge"), notImage: () => t("imageUnsupported"), noFile: () => t("announcementNotPdf"), tooMany: () => t("tooManyRequests") }[key]();
  return NextResponse.json({ error }, { status });
};

/** GET: the choices, the published file, what is missing and what changed since. */
export const GET = route<Params>(`GET ${PATH}`, { ns: "apiError" }, async (_request, { id }) => {
  await guard(id);
  return NextResponse.json(await announcementState(id, await getLocale()), { headers: { "Cache-Control": "private, no-store" } });
});

/** PUT: the choices for the generated announcement; nothing is published. */
export const PUT = route<Params>(`PUT ${PATH}`, { ns: "apiError" }, async (request, { id }) => {
  await guard(id);
  const options = await parseBody(request, announcementOptionsSchema, { ns: "common", key: "validationFailed" });
  await saveAnnouncementOptions(id, options);
  return NextResponse.json(await announcementState(id, await getLocale()));
});

/** POST: a PDF of one's own (`kind=file`, published at once) or the logo of the generated one (`kind=logo`). */
export const POST = route<Params>(`POST ${PATH}`, { ns: "apiError" }, async (request, { id }) => {
  const session = await guard(id);
  if (!(await consumeRateLimit(`announcement-upload:${clientIp(request)}`, 20, 60_000)).allowed) return refuse("tooMany", 429);
  if (Number(request.headers.get("content-length")) > MAX_ANNOUNCEMENT_BYTES * 1.2) return refuse("tooLarge", 413);
  const form = await readForm(request);
  const file = form.get("file");
  const logo = form.get("kind") === "logo";
  if (!(file instanceof File) || file.size === 0) return refuse(logo ? "notImage" : "noFile", 400);
  if (file.size > (logo ? MAX_IMAGE_BYTES : MAX_ANNOUNCEMENT_BYTES)) return refuse(logo ? "imageTooLarge" : "tooLarge", 413);
  const bytes = new Uint8Array(await file.arrayBuffer());
  const refusal = logo ? await uploadAnnouncementLogo(id, bytes) : await uploadAnnouncement(id, bytes, file.name);
  if (refusal) return refuse(refusal, 415);
  await audit(id, session, logo ? "logo" : "upload");
  return NextResponse.json(await announcementState(id, await getLocale()), { status: 201 });
});

/** DELETE `?what=logo`: the logo; else the published file. The choices stay. */
export const DELETE = route<Params>(`DELETE ${PATH}`, { ns: "apiError" }, async (request, { id }) => {
  const session = await guard(id);
  const what = new URL(request.url).searchParams.get("what") === "logo" ? "logo" : "file";
  await removeAnnouncement(id, what);
  await audit(id, session, `delete ${what}`);
  return NextResponse.json(await announcementState(id, await getLocale()));
});
