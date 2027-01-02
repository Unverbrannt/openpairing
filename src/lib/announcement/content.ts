/** The facts in words, in the language of the announcement. */
import { getTranslations } from "next-intl/server";
import type { Locale } from "@/i18n/config";
import { POINTS_TEXT } from "@/lib/byes/rules";
import { byeRuleLines } from "@/lib/byes/summary";
import { reasonText } from "@/lib/fees/tiers";
import { localeFormat } from "@/lib/locale-format";
import { FIDE_LIST_NAME } from "@/lib/rating-lists/used-rating";
import { phaseRanges } from "@/lib/round-phases/phases";
import { tiebreakName } from "@/lib/tiebreak/label-key";
import { getServerBaseUrl } from "@/lib/url/server-base-url";
import { announcementFacts, type AnnouncementRow } from "./facts";
import { ANNOUNCEMENT_SECTIONS, type AnnouncementOptions, type AnnouncementSection } from "./options";

export interface AnnouncementContent {
  title: string;
  heading: string;
  subtitle: string;
  intro: string;
  sections: { key: AnnouncementSection; heading: string; lines: string[] }[];
  texts: AnnouncementOptions["texts"];
  /** The address the QR code leads to, while the registration is open. */
  qr: { url: string; caption: string } | null;
  page: (page: number, total: number) => string;
}

export async function announcementContent(row: AnnouncementRow, options: AnnouncementOptions): Promise<AnnouncementContent> {
  const locale = options.locale as Locale;
  const facts = announcementFacts(row);
  const format = localeFormat(locale);
  const t = await getTranslations({ locale });
  const money = (amount: number, currency: string) => (amount === 0 ? t("announcement.free") : `${format.number(amount, Number.isInteger(amount) ? {} : { minimumFractionDigits: 2 })} ${currency === "EUR" ? "€" : currency}`);
  const timed = (s: { format: "STANDARD" | "RAPID" | "BLITZ"; timeControl: string }) => `${t(`matchFormat.${s.format}`)} ${s.timeControl}`;
  const url = facts.registration?.online ? `${getServerBaseUrl()}/public/tournaments/${facts.registration.online}/register` : null;

  const lines: { [K in AnnouncementSection]: () => [string, (string | null | undefined | false)[]] } = {
    organizer: () => [t("tournament.organizer"), [facts.organizer!.name, ...(facts.organizer!.address?.split(/\r?\n/) ?? [])]],
    venue: () => [t("tournament.location"), [[facts.venue!.postalCode, facts.venue!.location].filter((x) => x && !(x === facts.venue!.postalCode && facts.venue!.location.includes(x))).join(" ")]],
    dates: () => [t("common.date"), [format.dayRange(facts.dates!.from, facts.dates!.to)]],
    schedule: () => [t("tabs.schedule"), facts.schedule!.map((r) => `${t("byes.round", { round: r.round })}: ${format.dateTime(r.at)}`)],
    mode: () => [t("it1.tournamentSystem"), [t(`tournamentType.${facts.mode.type}`), facts.mode.rounds !== null && `${t("common.rounds")}: ${facts.mode.rounds}`]],
    timeControl: () => {
      const c = facts.timeControl!;
      if (c.phases) return [t("tournament.timeControl"), phaseRanges(c.phases, c.rounds).map((p) => `${p.from === p.to ? t("roundPhases.rangeOne", { from: p.from }) : t("roundPhases.range", { from: p.from, to: p.to })}: ${timed(p)}`)];
      if (c.sections) return [t("tournament.timeControl"), c.sections.map((s) => `${s.games} × ${timed(s)}`)];
      return [t("tournament.timeControl"), [`${c.text} (${t(`timeControlType.${c.type!}`)})`]];
    },
    grace: () => [t("announcement.grace"), [t("announcement.minutes", { minutes: facts.grace!.minutes })]],
    tiebreaks: () => [t("tabs.tiebreaks"), facts.tiebreaks!.map((type, i) => `${i + 1}. ${tiebreakName({ type, abbreviation: type }, (k) => t(`tiebreak.labels.${k}` as never))}`)],
    rated: () => [t("announcement.rated"), [facts.rated.national && "DWZ", facts.rated.fide && (FIDE_LIST_NAME[facts.rated.fide as keyof typeof FIDE_LIST_NAME] ?? "FIDE"), !facts.rated.national && !facts.rated.fide && t("announcement.unrated")]],
    fee: () => [
      t("fees.title"),
      [
        `${t("fees.normalPrice")}: ${money(facts.fee!.amount, facts.fee!.currency)}`,
        ...facts.fee!.tiers.map((tier) => `${reasonText(tier, (k, v) => t(`fees.reason.${k}` as never, v as never), (day) => format.day(day))}: ${money(tier.price, facts.fee!.currency)}`),
      ],
    ],
    prizes: () => [
      t("tabs.prizes"),
      [
        ...facts.prizes!.places.map((p) => `${p.place}. ${t("prize.place")}: ${money(p.amount, facts.prizes!.currency)}`),
        ...facts.prizes!.categories.map((c) => `${c.name}: ${c.amounts.map((a) => money(a, facts.prizes!.currency)).join(" / ")}`),
      ],
    ],
    registration: () => [t("selfService.registration"), [url, facts.registration!.deadline && `${t("selfService.registrationDeadline")}: ${format.dateTime(facts.registration!.deadline)}`, !url && !facts.registration!.deadline && t("announcement.byInvitation")]],
    capacity: () => [t("announcement.capacity"), [t("announcement.atMost", { max: facts.capacity!.max })]],
    byes: () => {
      const { rules, cutoffHours } = facts.byes!;
      const open = rules.rounds.some((p) => p !== null);
      return [
        t("byes.title"),
        [
          ...byeRuleLines(rules).map((l) => `${t("byes.round", { round: l.rounds })}: ${l.points === null ? t("byes.closed") : t("byes.worth", { points: POINTS_TEXT[l.points] })}`),
          open && rules.max !== null && t("byes.ruleMax", { max: rules.max }),
          open && rules.maxScoring !== null && t("byes.ruleScoring", { max: rules.maxScoring }),
          open && t("byes.ruleCutoff", { hours: cutoffHours }),
          open && rules.approval && t("byes.ruleApproval"),
        ],
      ];
    },
    accommodations: () => [
      t("accommodation.title"),
      facts.accommodations!.map((h) =>
        [
          h.name, h.address, h.distanceKm !== undefined && `${format.number(h.distanceKm, { maximumFractionDigits: 1 })} km`, h.price && (h.until ? `${h.price} (${t("accommodation.fields.until")}: ${format.day(h.until)})` : h.price),
          h.code && `${t("accommodation.fields.code")}: ${h.code}`, h.contact, h.url,
        ].filter(Boolean).join(", "),
      ),
    ],
    contact: () => [
      t("legal.impressum.contactHeading"),
      [facts.contact!.director && `${t("tournament.directorLabel")}: ${facts.contact!.director}`, facts.contact!.chiefArbiter && `${t("tournament.chiefArbiterLabel")}: ${facts.contact!.chiefArbiter}`, facts.contact!.email, facts.contact!.website],
    ],
  };
  return {
    title: row.name,
    heading: t("announcement.title"),
    subtitle: [facts.dates && format.dayRange(facts.dates.from, facts.dates.to), facts.venue?.location].filter(Boolean).join(" · "),
    intro: options.intro,
    sections: ANNOUNCEMENT_SECTIONS.filter((key) => facts[key] !== null && !options.hidden.includes(key)).map((key) => {
      const [heading, list] = lines[key]();
      return { key, heading, lines: list.filter((l): l is string => !!l) };
    }),
    texts: options.texts,
    qr: options.qr && url ? { url, caption: t("announcement.qr") } : null,
    page: (page, totalPages) => t("pagination.pageOf", { page, totalPages }),
  };
}
