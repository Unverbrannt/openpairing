import { ImageResponse } from "next/og";
import { getTranslations } from "next-intl/server";
import { yearLines } from "@/components/profile/year-review";
import { clubRowNotFound } from "@/lib/api/club-rating";
import { route } from "@/lib/api/route";
import { profileView } from "@/lib/profile/audience";
import { parsePlayerProfileKey } from "@/lib/profile/key";
import { resolvePlayerProfile } from "@/lib/public/resolve-player-profile";
import { loadYearReview } from "@/lib/stats/player-load";

/** The player's year as a picture to share: made when the player asks for it, for nobody else. */
export const GET = route<{ slugOrId: string }>("GET /api/public/players/[slugOrId]/year-review.png", { ns: "common" }, async (request, { slugOrId }) => {
  const resolved = await resolvePlayerProfile(slugOrId);
  if (resolved?.kind !== "canonical") return clubRowNotFound();
  const { profile, entry } = resolved;
  const view = await profileView(profile.profileKey);
  if (!view.owner) return clubRowNotFound();
  const parsed = parsePlayerProfileKey(profile.profileKey);
  const ids = { pkz: entry?.pkz ?? (parsed?.type === "dsb" ? parsed.pkz : null), fideId: entry?.fideId ?? (parsed?.type === "fide" ? parsed.fideId : null) };
  const loaded = await loadYearReview(profile.profileKey, view, ids, Number(new URL(request.url).searchParams.get("year")) || undefined);
  if (!loaded?.review) return clubRowNotFound();
  const t = await getTranslations("stats");
  const name = profile.displayName ?? profile.claimedByUser?.name ?? entry?.name ?? "";
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", padding: 64, background: "#1c1c1a", color: "#eae6dd", justifyContent: "space-between" }}>
        <div style={{ display: "flex", flexDirection: "column" }}>
          <div style={{ fontSize: 34, color: "#7fb98d" }}>{t("year.title", { year: String(loaded.review.year) })}</div>
          <div style={{ fontSize: 68, fontWeight: 700 }}>{name}</div>
        </div>
        <div style={{ display: "flex", flexDirection: "column" }}>
          {yearLines(t, loaded.review).map((l) => (
            <div key={l.label} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", borderTop: "2px solid #3a3a36", padding: "20px 0" }}>
              <div style={{ fontSize: 30, color: "#bdb6a3" }}>{l.label}</div>
              {/* The picture's font has no arrow and no typographic minus. */}
              <div style={{ fontSize: 34, fontWeight: 700, maxWidth: 680, textAlign: "right" }}>{l.value.replaceAll("→", "-").replaceAll("−", "-")}</div>
            </div>
          ))}
        </div>
        <div style={{ fontSize: 26, color: "#bdb6a3" }}>openpairing.org</div>
      </div>
    ),
    { width: 1080, height: 1080, headers: { "cache-control": "private, no-store", "content-disposition": `attachment; filename="${loaded.review.year}.png"` } },
  );
});
