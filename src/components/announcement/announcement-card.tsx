import { Download, FileText } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { getFormat } from "@/i18n/get-format";
import { publishedAnnouncement } from "@/lib/announcement/store";

/** The published announcement on the tournament page: to read, to save, and when it last changed. */
export async function AnnouncementCard({ tournament }: { tournament: { id: string; publicSlug: string | null } }) {
  const row = await publishedAnnouncement(tournament.id);
  if (!row) return null;
  const [t, tm, format] = await Promise.all([getTranslations("announcement"), getTranslations("matchFormat"), getFormat()]);
  // The moment in the address: nobody sees an old copy after a change.
  const url = `/api/public/tournaments/${tournament.publicSlug ?? tournament.id}/announcement?v=${row.publishedAt!.getTime()}`;
  return (
    <section className="bg-form-card" style={{ marginBottom: 20, display: "flex", flexWrap: "wrap", alignItems: "center", gap: "8px 14px" }} data-testid="announcement-card">
      <div style={{ flex: "1 1 200px" }}>
        <h2 style={{ margin: 0 }}>{t("title")}</h2>
        <p style={{ margin: 0, fontSize: "0.75rem", color: "var(--bg-muted)" }}>{t("updated", { date: format.date(row.publishedAt) })}</p>
      </div>
      <a href={url} target="_blank" rel="noopener" className="bg-btn sm"><FileText size={14} aria-hidden /> {t("view")}</a>
      <a href={`${url}&download=1`} className="bg-btn sm ghost"><Download size={14} aria-hidden /> {tm("download")}</a>
    </section>
  );
}
