"use client";

// The statistics of a player or a tournament: a few on top, the rest by
// subject to open. Every one says what it means, how many games it rests on,
// and shows these games on a click.

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { apiFetch } from "@/lib/client/api-fetch";
import type { ListedGame } from "@/lib/stats/player-load";
import type { Line, Stat } from "@/lib/stats/types";
import { MIN_GAMES } from "@/lib/stats/types";
import { PlaceChart } from "./place-chart";
import { SquareMap } from "./square-map";
import { useStatText } from "./stat-text";

export interface ExtraStat {
  key: string;
  area: string;
  content: React.ReactNode;
}
interface Props {
  stats: readonly Stat[];
  /** How many games there are at all. */
  total: number;
  /** Shown on top, in this order. */
  top: readonly string[];
  areas: readonly string[];
  /** Answers with `{ games }`, the list the statistics point into. */
  gamesUrl: string;
  /** Changes with the statistics: the list is then read again. */
  version: string;
  /** A game's page where its moves can be played through. */
  replayHref?: string;
  /** Cards that are no `Stat`, e.g. the map. */
  extra?: readonly ExtraStat[];
  /** The statistics name rounds of one tournament: no tournament column. */
  single?: boolean;
}

export function StatsView({ stats, total, top, areas, gamesUrl, version, replayHref, extra = [], single = false }: Props) {
  const { t } = useStatText();
  const [open, setOpen] = useState<{ title: string; games: readonly number[] } | null>(null);
  const first = top.flatMap((key) => stats.filter((s) => s.key === key));
  const shown = new Set(first.map((s) => s.key));
  if (total < MIN_GAMES && stats.length === 0) {
    return (
      <p className="text-sm" style={{ color: "var(--bg-muted)" }} data-testid="stats-too-few">
        {t("tooFew", { count: total, min: MIN_GAMES })}
      </p>
    );
  }
  const card = (s: Stat) => <StatCard key={s.key} stat={s} total={total} onGames={(title, games) => setOpen({ title, games })} />;
  return (
    <div className="space-y-4" data-testid="stats">
      {first.length > 0 && <div className="stats-grid">{first.map(card)}</div>}
      {areas.map((area) => {
        const own = stats.filter((s) => s.area === area && !shown.has(s.key));
        const more = extra.filter((e) => e.area === area);
        if (own.length + more.length === 0) return null;
        return (
          <details key={area} className="stats-area" data-testid={`stats-area-${area}`}>
            <summary>
              {t(`area.${area}`)} <span className="count">{own.length + more.length}</span>
            </summary>
            <div className="stats-grid">
              {own.map(card)}
              {more.map((e) => (
                <section key={e.key} className="stats-card" data-stat={e.key}>
                  <h4>{t(`name.${e.key}`)}</h4>
                  <p className="stats-help">{t(`help.${e.key}`)}</p>
                  {e.content}
                </section>
              ))}
            </div>
          </details>
        );
      })}
      {open && <GamesDialog key={version} {...open} url={gamesUrl} single={single} replayHref={replayHref} onClose={() => setOpen(null)} />}
    </div>
  );
}

/** White wins, draws, Black wins (or wins, draws, losses) as one bar; the numbers stand beside it. */
function ScoreBar({ value }: { value: Extract<Line["value"], { kind: "score" }> }) {
  const parts = [
    [value.wins, "var(--bg-accent)"],
    [value.draws, "var(--bg-rule2)"],
    [value.losses, "var(--bg-dark)"],
  ] as const;
  return (
    <span aria-hidden className="stats-bar">
      {parts.map(([n, color], i) => n > 0 && <span key={i} style={{ flexGrow: n, background: color }} />)}
    </span>
  );
}

function StatCard({ stat, total, onGames }: { stat: Stat; total: number; onGames: (title: string, games: readonly number[]) => void }) {
  const { t, text, value } = useStatText();
  const title = t(`name.${stat.key}`);
  return (
    <section className={stat.series ? "stats-card wide" : "stats-card"} data-stat={stat.key}>
      <h4>{title}</h4>
      <p className="stats-help">{t(`help.${stat.key}`)}</p>
      <dl>
        {stat.lines.map((line, i) => {
          const label = line.label === undefined ? null : text(line.label);
          const shown = value(line.value);
          const own = line.games;
          return (
            <div key={i} className={label === null ? "alone" : undefined}>
              {label !== null && <dt>{label}</dt>}
              <dd>
                {line.value.kind === "score" && <ScoreBar value={line.value} />}
                {own && own.length > 0 ? (
                  <button type="button" onClick={() => onGames(label ? `${title}: ${label}` : title, own)}>
                    {shown}
                  </button>
                ) : (
                  shown
                )}
              </dd>
            </div>
          );
        })}
      </dl>
      {stat.squares && <SquareMap squares={stat.squares} />}
      {stat.series && <PlaceChart series={stat.series} />}
      <p className="stats-based">
        {t("based", { count: stat.based })}
        {stat.from !== "results" && ` · ${t(`from.${stat.from}`, { count: total })}`}
        {stat.games.length > 0 && (
          <>
            {" · "}
            <button type="button" onClick={() => onGames(title, stat.games)}>
              {t("showGames")}
            </button>
          </>
        )}
      </p>
    </section>
  );
}

const STEP = 50;

function GamesDialog({ title, games, url, single, replayHref, onClose }: { title: string; games: readonly number[]; url: string; single: boolean; replayHref?: string; onClose: () => void }) {
  const { t, format } = useStatText();
  const dialog = useRef<HTMLDialogElement>(null);
  const [all, setAll] = useState<ListedGame[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [limit, setLimit] = useState(STEP);
  useEffect(() => dialog.current?.showModal(), []);
  useEffect(() => {
    const ctrl = new AbortController();
    void apiFetch<{ games: ListedGame[] }>(url, { cache: "no-store", signal: ctrl.signal, errorBody: "skip" })
      .then((r) => (r.ok ? setAll(r.data.games) : setFailed(true)))
      .catch(() => !ctrl.signal.aborted && setFailed(true));
    return () => ctrl.abort();
  }, [url]);
  const rows = all ? [...games].reverse().flatMap((i) => (all[i] ? [all[i]] : [])) : [];
  return (
    <dialog ref={dialog} className="stats-dialog" onClose={onClose} aria-label={title} data-testid="stats-games">
      <div className="flex items-start justify-between gap-4">
        <h3 className="bg-h3" style={{ margin: 0 }}>{title}</h3>
        <button type="button" className="bg-btn sm ghost" onClick={() => dialog.current?.close()}>
          {t("close")}
        </button>
      </div>
      {failed && <p role="alert">{t("gamesFailed")}</p>}
      {!all && !failed && <p>{t("loading")}</p>}
      {all && (
        <div style={{ overflowX: "auto" }}>
          <table className="bg-table">
            <tbody>
              {rows.slice(0, limit).map((g, i) => (
                <tr key={i}>
                  <td className="num text-xs">{g.day ? format.day(g.day) : ""}</td>
                  <td>
                    {single ? "" : `${g.tournament}, `}
                    {t("roundNo", { round: g.round })}
                  </td>
                  <td>{g.white}</td>
                  <td className="num whitespace-nowrap">{g.result}</td>
                  <td>{g.black}</td>
                  {replayHref && (
                    <td>
                      {g.replay && (
                        <Link href={`${replayHref}${encodeURIComponent(g.replay)}`} className="underline underline-offset-2">
                          {t("replay")}
                        </Link>
                      )}
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
          {rows.length > limit && (
            <button type="button" className="bg-btn sm ghost" style={{ marginTop: 12 }} onClick={() => setLimit((n) => n + STEP)}>
              {t("more", { count: rows.length - limit })}
            </button>
          )}
        </div>
      )}
    </dialog>
  );
}
