import type { Metadata } from "next";
import Link from "next/link";
import { db } from "@/lib/db";
import { getTranslations } from "next-intl/server";
import { loadChromeData } from "@/lib/public/chrome-data";
import { PublicTournamentChrome } from "@/components/public/public-tournament-chrome";
import { RoundChips } from "@/components/board-grid/round-chips";
import { Tag } from "@/components/board-grid/tag";
import { loadPublishedGames } from "@/lib/score-sheets/store";
import { AnimatedBoard } from "@/components/chess960/animated-board";
import { GameViewer } from "@/components/public/game-viewer";
import { BroadcastLiveRefresher } from "@/components/public/broadcast-live-refresher";
import { boardPhase, isPublicBoard, PUBLIC_GAME_WHERE, type BoardPhase } from "@/lib/broadcast/phase";
import { replayCached, replayGame, trailOf } from "@/lib/broadcast/replay";
import { formatClock } from "@/lib/broadcast/clock";
import { shownNames } from "@/lib/broadcast/linked-players";
import { buildPageTitle } from "@/lib/metadata/page-title";
import { gamesAsOf } from "@/lib/broadcast/states";
import { shownResult } from "@/lib/broadcast/outcome";
import { getBroadcastSnapshot } from "@/lib/broadcast/snapshots";
import { visitorView } from "@/lib/broadcast/viewer";
import { DelayNotice } from "@/components/public/delay-notice";
import { getPublicTournamentMeta, tournamentContexts } from "@/lib/metadata/tournament-meta";

export async function generateMetadata({
  params,
  searchParams,
}: {
  params: Promise<{ slugOrId: string }>;
  searchParams?: Promise<{ round?: string }>;
}): Promise<Metadata> {
  const { slugOrId } = await params;
  const sp = (await searchParams) ?? {};
  const t = await getTranslations("pageTitle");
  const tb = await getTranslations("broadcast");
  const tournament = await getPublicTournamentMeta(slugOrId);
  if (!tournament) return {};
  const qualifiers: string[] = [];
  if (sp.round) qualifiers.push(t("round", { n: sp.round }));
  return {
    title: buildPageTitle({
      page: tb("gamesHeading"),
      qualifiers,
      contexts: tournamentContexts(tournament),
    }),
  };
}

interface GameCard {
  /** From a score sheet the player confirmed; the official result where it differs. */
  sheet?: { official: string | null };
  id: string;
  status: "LIVE" | "FINISHED" | "UNMATCHED";
  phase: BoardPhase;
  trail?: string[];
  pgn: string;
  currentFen: string;
  moveCount: number;
  resultTag: string | null;
  venueBoard: number | null;
  whiteClockSec: number | null;
  blackClockSec: number | null;
  whiteName: string;
  blackName: string;
}

export default async function PublicGamesPage({
  params,
  searchParams,
}: {
  params: Promise<{ slugOrId: string }>;
  searchParams: Promise<{ round?: string; game?: string }>;
}) {
  const { slugOrId } = await params;
  const { round: roundParam, game: gameParam } = await searchParams;

  const chrome = await loadChromeData(slugOrId);
  const { tournament, basePath } = chrome;
  const t = await getTranslations("broadcast");
  const ts = await getTranslations("scoreSheet");

  const rounds = await db.round.findMany({
    where: { tournamentId: tournament.id },
    orderBy: { roundNumber: "asc" },
    select: {
      id: true,
      roundNumber: true,
      _count: { select: { broadcastGames: { where: { ...PUBLIC_GAME_WHERE, OR: [...PUBLIC_GAME_WHERE.OR] } } } },
    },
  });
  const view = await visitorView(tournament.id);
  const confirmed = await loadPublishedGames(tournament.id, undefined, view.cutoff);
  const roundsWithGames = rounds.filter((r) => r._count.broadcastGames > 0 || confirmed.some((g) => g.round === r.roundNumber));

  const requested = Number.parseInt(roundParam ?? "", 10);
  const selectedRound =
    rounds.find((r) => r.roundNumber === requested) ??
    roundsWithGames.at(-1) ??
    rounds.at(-1) ??
    null;

  const chromeBlock = (
    <PublicTournamentChrome
      activeTab="games"
      basePath={basePath}
      tournament={tournament}
      currentRound={chrome.currentRound}
      roundsPlayed={chrome.roundsPlayed}
      event={chrome.event}
      editHref={chrome.editHref}
      playerCount={chrome.playerCount}
      hasBroadcastGames={chrome.hasBroadcastGames}
    />
  );

  if (!selectedRound || !chrome.hasBroadcastGames) {
    return (
      <>
        {chromeBlock}
        <div className="mx-auto max-w-6xl" style={{ padding: "24px 32px" }}>
          <div className="bg-empty">
            <h3>{t("noGames")}</h3>
            <p>{t("publicNoBroadcast")}</p>
          </div>
        </div>
      </>
    );
  }

  const stored = await db.broadcastGame.findMany({
    where: { roundId: selectedRound.id },
    orderBy: [{ venueBoard: "asc" }, { createdAt: "asc" }],
    include: {
      source: { select: { kind: true, status: true, interruptedAt: true } },
      pairing: {
        include: {
          whitePlayer: { select: { name: true, fideId: true } },
          blackPlayer: { select: { name: true, fideId: true } },
        },
      },
      boardPairing: {
        include: {
          whitePlayer: { select: { name: true, fideId: true } },
          blackPlayer: { select: { name: true, fideId: true } },
        },
      },
    },
  });

  // Only boards where a game is played, or was.
  const rows = (await gamesAsOf(stored, view.cutoff)).filter(isPublicBoard);

  const games: GameCard[] = rows.map((g) => ({
    id: g.id,
    status: g.status,
    phase: boardPhase(g),
    trail: g.status === "LIVE" ? trailOf(replayCached(g.pgn)) : undefined,
    pgn: g.pgn,
    currentFen: g.currentFen,
    moveCount: g.moveCount,
    resultTag: shownResult(g),
    venueBoard: g.venueBoard,
    whiteClockSec: g.whiteClockSec,
    blackClockSec: g.blackClockSec,
    ...shownNames(g),
  }));
  for (const g of confirmed.filter((g) => g.round === selectedRound.roundNumber)) {
    const { plies, startFen } = replayGame(g.pgn);
    games.push({ id: g.id, status: "FINISHED", phase: "finished", pgn: g.pgn, currentFen: plies.at(-1)?.fen ?? startFen, moveCount: plies.length, resultTag: g.resultTag, venueBoard: g.board, whiteClockSec: null, blackClockSec: null, whiteName: g.white, blackName: g.black, sheet: { official: g.differs ? g.official : null } });
  }
  // LIVE first, then by venue board (no silent truncation — all games render).
  games.sort((a, b) => {
    const la = a.status === "LIVE" ? 0 : 1;
    const lb = b.status === "LIVE" ? 0 : 1;
    if (la !== lb) return la - lb;
    return (a.venueBoard ?? 999) - (b.venueBoard ?? 999);
  });

  const selectedGame = gameParam ? games.find((g) => g.id === gameParam) ?? null : null;
  const gamesPath = `${basePath}/games`;
  const lists = [
    { running: true, games: games.filter((g) => g.status === "LIVE") },
    { running: false, games: games.filter((g) => g.status !== "LIVE") },
  ].filter((l) => l.games.length > 0);
  const playedRounds = roundsWithGames.map((r) => r.roundNumber);

  return (
    <>
      {chromeBlock}
      <BroadcastLiveRefresher
        slugOrId={tournament.publicSlug ?? tournament.id}
        initialRevision={view.cutoff === null ? tournament.broadcastRevision : (await getBroadcastSnapshot(tournament.id, view)).revision}
      />
      <div
        className="mx-auto max-w-6xl space-y-4"
        style={{ padding: "24px 32px" }}
        data-testid="broadcast-page-body"
      >
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="bg-h2">
            {t("gamesHeading")}{" "}
            <span className="count">
              {t("roundScope", { round: selectedRound.roundNumber })} ·{" "}
              {t("gamesCount", { count: games.length })}
            </span>
          </h2>
          <div className="flex items-center gap-3">
            <a
              className="text-sm underline underline-offset-2"
              href={`/api/public/tournaments/${tournament.publicSlug ?? tournament.id}/games.pgn?round=${selectedRound.roundNumber}`}
            >
              {t("downloadRoundPgn")}
            </a>
            <a
              className="text-sm underline underline-offset-2"
              href={`/api/public/tournaments/${tournament.publicSlug ?? tournament.id}/games.pgn`}
            >
              {t("downloadAllPgn")}
            </a>
          </div>
        </div>

        <DelayNotice view={view} />

        <RoundChips
          total={tournament.rounds}
          played={Math.max(...playedRounds, 0)}
          current={selectedRound.roundNumber}
          hrefFor={(round) => `${gamesPath}?round=${round}`}
        />

        {selectedGame ? (
          <div className="space-y-3">
            <Link
              href={`${gamesPath}?round=${selectedRound.roundNumber}`}
              className="text-sm underline underline-offset-2"
            >
              ‹ {t("backToGames")}
            </Link>
            <div className="flex flex-wrap items-baseline gap-2">
              <h3 className="text-lg font-semibold">
                {selectedGame.whiteName} – {selectedGame.blackName}
              </h3>
              <GameTag phase={selectedGame.phase} status={selectedGame.status} resultTag={selectedGame.resultTag} t={t} />
              {selectedGame.sheet && <a className="text-sm underline underline-offset-2" href={`/api/public/tournaments/${tournament.publicSlug ?? tournament.id}/games.pgn?sheet=${selectedGame.id}`} data-testid="sheet-pgn">{ts("downloadPgn")}</a>}
            </div>
            {selectedGame.sheet && <p className="text-sm">{ts("fromSheet")}{selectedGame.sheet.official && <strong> ⚠ {ts("officialIs", { official: selectedGame.sheet.official })}</strong>}</p>}
            <GameViewer
              pgn={selectedGame.pgn}
              whiteName={selectedGame.whiteName}
              blackName={selectedGame.blackName}
              resultTag={selectedGame.resultTag}
              status={selectedGame.status}
              whiteClockSec={selectedGame.whiteClockSec}
              blackClockSec={selectedGame.blackClockSec}
              interrupted={selectedGame.phase === "interrupted"}
            />
          </div>
        ) : games.length === 0 ? (
          <div className="bg-empty">
            <h3>{t("noGames")}</h3>
            <p>{t("noGamesForRound")}</p>
          </div>
        ) : (
          lists.map((list) => (
            <section key={String(list.running)} className="space-y-3">
              {lists.length > 1 && <h3 className="text-base font-semibold">{t(list.running ? "runningGames" : "finishedGames")}</h3>}
          <ul
            className="grid list-none grid-cols-1 gap-4 p-0 sm:grid-cols-2 lg:grid-cols-3"
            data-testid={list.running ? "broadcast-games-running" : "broadcast-games-grid"}
          >
            {list.games.map((game) => (
              <li key={game.id}>
                <Link
                  href={`${gamesPath}?round=${selectedRound.roundNumber}&game=${game.id}`}
                  data-testid="broadcast-game-card"
                  className="block rounded-md border p-3 transition-colors hover:bg-accent motion-reduce:transition-none"
                >
                  <div className="mb-2 flex items-center justify-between gap-2 text-sm">
                    <span className="font-mono text-xs" style={{ color: "var(--bg-muted)" }}>
                      {game.venueBoard !== null ? `${t("colBoard")} ${game.venueBoard}` : "—"}
                    </span>
                    {game.sheet?.official && <span className="text-xs">⚠ {ts("officialIs", { official: game.sheet.official })}</span>}
                    <GameTag phase={game.phase} status={game.status} resultTag={game.resultTag} t={t} />
                  </div>
                  <AnimatedBoard
                    fen={game.currentFen}
                    trail={game.trail}
                    size="100%"
                    className="h-auto w-full"
                    ariaLabel={`${game.whiteName} – ${game.blackName}`}
                  />
                  <div className="mt-2 space-y-0.5 text-sm">
                    <div className="flex justify-between gap-2">
                      <span className="truncate">{game.whiteName}</span>
                      <span className="font-mono text-xs tabular-nums" style={{ color: "var(--bg-muted)" }}>
                        {formatClock(game.whiteClockSec)}
                      </span>
                    </div>
                    <div className="flex justify-between gap-2">
                      <span className="truncate">{game.blackName}</span>
                      <span className="font-mono text-xs tabular-nums" style={{ color: "var(--bg-muted)" }}>
                        {formatClock(game.blackClockSec)}
                      </span>
                    </div>
                  </div>
                </Link>
              </li>
            ))}
          </ul>
            </section>
          ))
        )}
      </div>
    </>
  );
}

function GameTag({
  phase,
  status,
  resultTag,
  t,
}: {
  phase: BoardPhase;
  status: GameCard["status"];
  resultTag: string | null;
  t: Awaited<ReturnType<typeof getTranslations<"broadcast">>>;
}) {
  if (phase === "interrupted") return <Tag variant="warn">{t("connectionLost")}</Tag>;
  if (status === "LIVE") return <Tag variant="err">{t("liveBadge")}</Tag>;
  if (resultTag) return <Tag>{resultTag}</Tag>;
  return <Tag variant="default">{t(`gameStatus_${status}`)}</Tag>;
}
