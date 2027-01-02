"use client";

import { FIDE_LIST_NAME } from "@/lib/rating-lists/used-rating";
import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { IdCard } from "lucide-react";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import type { PlayerCard } from "@/lib/player-card";
import { useFormat } from "@/i18n/use-format";
import { ReportMarks } from "@/components/player-reports/reports";
import { PlayerCardBody } from "./player-card-body";
import { loadPlayerCard } from "./round-api";

/** What a click on a name does. `of`: the tournament of the player row, where a page lists players of several stages. */
type Names = { open: (playerId: string, of?: string) => void } | { publicSlug: string };
const NamesContext = createContext<Names | null>(null);

/**
 * Around the pages of a tournament (both layouts). Dashboard: a click on a
 * name opens the player's statistics beside the page (over it on a phone);
 * nothing of the page behind it changes. `publicSlug`: the public pages, where
 * a name is a link to the player's own page.
 */
export function PlayerCardScope({ tournamentId, publicSlug, children }: { tournamentId: string; publicSlug?: string; children: ReactNode }) {
  if (publicSlug) return <PublicNames publicSlug={publicSlug}>{children}</PublicNames>;
  return <CardSheet tournamentId={tournamentId}>{children}</CardSheet>;
}

function PublicNames({ publicSlug, children }: { publicSlug: string; children: ReactNode }) {
  const names = useMemo(() => ({ publicSlug }), [publicSlug]);
  return <NamesContext.Provider value={names}>{children}</NamesContext.Provider>;
}

function CardSheet({ tournamentId, children }: { tournamentId: string; children: ReactNode }) {
  const [shown, setShown] = useState<{ playerId: string; of?: string } | null>(null);
  const names = useMemo(() => ({ open: (playerId: string, of?: string) => setShown({ playerId, of }) }), []);
  return (
    <NamesContext.Provider value={names}>
      {children}
      <Sheet open={shown !== null} onOpenChange={(open) => !open && setShown(null)}>
        <SheetContent className="player-card w-full overflow-y-auto p-5 sm:max-w-xl data-[side=right]:w-full data-[side=right]:sm:max-w-xl">
          {shown !== null && <Card key={shown.playerId} tournamentId={shown.of ?? tournamentId} playerId={shown.playerId} />}
        </SheetContent>
      </Sheet>
    </NamesContext.Provider>
  );
}

/** A player's name; inside a `PlayerCardScope` it opens the card or the player's page, elsewhere just the name. */
export function PlayerName({ id, name, of }: { id: string | undefined; name: string; of?: string }) {
  const names = useContext(NamesContext);
  const t = useTranslations("playerCard");
  if (!names || !id) return <>{name}</>;
  const title = `${t("title")}: ${name}`;
  return (
    <>
      {"publicSlug" in names ? (
        <Link className="player-name" title={title} href={`/public/tournaments/${encodeURIComponent(of ?? names.publicSlug)}/players/${id}`} prefetch={false}>
          {name}
        </Link>
      ) : (
        <button type="button" className="player-name" title={title} onClick={() => names.open(id, of)}>
          {name}
        </button>
      )}
      <ReportMarks playerId={id} />
    </>
  );
}

/** The card where a menu stands in the name's place: a small button beside it. */
export function PlayerCardButton({ id, name }: { id: string; name: string }) {
  const names = useContext(NamesContext);
  const t = useTranslations("playerCard");
  if (!names || !("open" in names)) return null;
  return (
    <button type="button" className="bg-btn ghost sm print:hidden" aria-label={`${t("title")}: ${name}`} title={`${t("title")}: ${name}`} onClick={() => names.open(id)}>
      <IdCard className="h-4 w-4" aria-hidden="true" />
    </button>
  );
}

function Card({ tournamentId, playerId }: { tournamentId: string; playerId: string }) {
  const t = useTranslations("playerCard");
  const tt = useTranslations("team");
  const tc = useTranslations("common");
  const format = useFormat();
  const [card, setCard] = useState<PlayerCard | "failed" | null>(null);
  useEffect(() => {
    let gone = false;
    loadPlayerCard(tournamentId, playerId)
      .then((res) => !gone && setCard(res.ok ? res.data.card : "failed"))
      .catch(() => !gone && setCard("failed"));
    return () => {
      gone = true;
    };
  }, [tournamentId, playerId]);

  if (card === null || card === "failed") {
    return (
      <SheetHeader>
        <SheetTitle>{t("title")}</SheetTitle>
        <SheetDescription role="status">{card === null ? tc("loading") : tc("error")}</SheetDescription>
      </SheetHeader>
    );
  }
  const facts = [
    { label: tc("club"), value: card.club },
    { label: tt("team"), value: card.team },
    { label: "DWZ", value: card.ratingNational || null },
    { label: FIDE_LIST_NAME[card.fideList], value: card.ratingInternational || null },
  ].filter((f) => f.value !== null && f.value !== "");
  return (
    <>
      <SheetHeader style={{ paddingInlineEnd: 32 }}>
        <SheetTitle>{[card.title, card.name].filter(Boolean).join(" ")}</SheetTitle>
        <SheetDescription>{`${tc("score")}: ${format.score(card.points)}`}</SheetDescription>
      </SheetHeader>
      <dl style={{ display: "grid", gridTemplateColumns: "auto 1fr", gap: "4px 14px", margin: 0 }}>
        {facts.map((f) => (
          <div key={f.label} style={{ display: "contents" }}>
            <dt style={{ color: "var(--bg-muted)" }}>{f.label}</dt>
            <dd style={{ margin: 0 }}>{f.value}</dd>
          </div>
        ))}
      </dl>
      <PlayerCardBody card={card} />
    </>
  );
}
