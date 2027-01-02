/** Tells a player that the arbiter entered, changed or removed their bye. Never throws. */
import { getTranslations } from "next-intl/server";
import { POINTS_TEXT, toByePoints } from "@/lib/byes/rules";
import { db } from "@/lib/db";
import { sendEmail } from "@/lib/email";
import { escapeHtml } from "@/lib/email-templates";
import { normalizeLocale } from "@/lib/email/locale";
import { getServerBaseUrl } from "@/lib/url/server-base-url";

export async function notifyByeChanged(change: { tournamentId: string; playerId: string; roundNumber: number; points: number | null }): Promise<void> {
  try {
    const player = await db.player.findFirst({
      where: { id: change.playerId, tournamentId: change.tournamentId },
      select: { name: true, email: true, preferredLocale: true, tournament: { select: { id: true, name: true, publicSlug: true, isTestCopy: true } } },
    });
    if (!player?.email || player.tournament.isTestCopy) return;
    const t = await getTranslations({ locale: normalizeLocale(player.preferredLocale), namespace: "byes" });
    const values = { name: player.name, round: change.roundNumber, points: change.points === null ? "" : POINTS_TEXT[toByePoints(change.points)], tournament: player.tournament.name };
    const link = `${getServerBaseUrl()}/public/tournaments/${encodeURIComponent(player.tournament.publicSlug || player.tournament.id)}`;
    await sendEmail({
      to: player.email,
      subject: t("mail.subject", values),
      html: `<div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 560px; margin: 0 auto; padding: 24px; color: #1a1a1a;"><p>${escapeHtml(t(change.points === null ? "mail.removed" : "mail.set", values))}</p><p><a href="${escapeHtml(link)}">${escapeHtml(player.tournament.name)}</a></p></div>`,
    });
  } catch (err) {
    console.error("[bye-changed] mail to the player failed", err);
  }
}
