"use client";

import { useEffect, useMemo, useState } from "react";
import { apiFetch } from "@/lib/client/api-fetch";
import { latestOnly } from "@/lib/client/latest-only";
import type { ProjectorGame, ProjectorGames } from "@/lib/hall/projector-games";
import { gamesOnShow, NO_SLOTS, nextSlots, PROJECTOR_LIVE_DEFAULTS, type LiveSlots, type ProjectorLive } from "@/lib/hall/projector-live";

const POLL_MS = 1_000;

/**
 * The live games of `round` and which of them are on the boards now. The
 * settings come with the games, so a change made anywhere shows within a
 * second; `chooseLive` shows one made on this screen at once and keeps it on
 * the server for every projector of the tournament.
 */
export function useLiveSlots(api: string, query: string, on: boolean, round: number | null) {
  const url = `${api}/games${query}`;
  const saver = useMemo(() => latestOnly((next: ProjectorLive) => apiFetch(`${api}/settings${query}`, { method: "PUT", body: next, errorBody: "skip" })), [api, query]);
  const [answer, setAnswer] = useState<(ProjectorGames & { round: number; offset: number }) | null>(null);
  const [now, setNow] = useState(0);
  const [turn, setTurn] = useState(0);
  const [slots, setSlots] = useState<LiveSlots & { turn: number }>({ ...NO_SLOTS, turn: 0 });

  useEffect(() => {
    if (!on || round === null) return;
    let timer: ReturnType<typeof setTimeout>;
    const abort = new AbortController();
    const poll = async () => {
      const mark = saver.mark();
      try {
        const r = await apiFetch<ProjectorGames>(`${url}${url.includes("?") ? "&" : "?"}round=${round}`, { cache: "no-store", signal: abort.signal, errorBody: "skip" });
        if (r.ok) {
          const offset = Date.parse(r.data.now) - Date.now();
          // Asked before a choice made here arrived: its settings are the old ones.
          const current = saver.settled(mark);
          setAnswer((a) => ({ ...r.data, live: a && !current ? a.live : r.data.live, round, offset }));
          setNow(Date.now() + offset);
        }
      } catch {
        if (abort.signal.aborted) return;
      }
      timer = setTimeout(poll, POLL_MS);
    };
    void poll();
    return () => {
      abort.abort();
      clearTimeout(timer);
    };
  }, [url, on, round, saver]);

  const offset = answer?.offset ?? 0;
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now() + offset), 1_000);
    return () => clearInterval(timer);
  }, [offset]);

  const live = answer?.live ?? PROJECTOR_LIVE_DEFAULTS;
  useEffect(() => {
    const timer = setInterval(() => setTurn((n) => n + 1), live.seconds * 1_000);
    return () => clearInterval(timer);
  }, [live.seconds]);

  const all = useMemo(() => (answer && answer.round === round ? answer.games : []), [answer, round]);
  const onShow = useMemo(() => gamesOnShow(all, live.lingerMinutes, now), [all, live.lingerMinutes, now]);
  const next = nextSlots(slots, onShow, live, turn !== slots.turn);
  if (turn !== slots.turn || next.cursor !== slots.cursor || next.ids.join() !== slots.ids.join()) setSlots({ ...next, turn });

  const games = useMemo(() => {
    const byId = new Map(onShow.map((g) => [g.id, g]));
    return next.ids.map((id) => byId.get(id)).filter((g): g is ProjectorGame => g !== undefined);
  }, [onShow, next.ids]);

  const chooseLive = (next: ProjectorLive) => {
    setAnswer((a) => (a ? { ...a, live: next } : a));
    saver.save(next);
  };
  return { games, onShow, all, live, offset, chooseLive };
}
