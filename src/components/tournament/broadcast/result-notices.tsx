"use client";

// Above the pairings: what the broadcast recognised and nobody entered yet,
// and where an entered result is not the one of the PGN.

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { apiFetch } from "@/lib/client/api-fetch";
import { resultsChanged } from "@/components/pairing/results-signal";
import type { GameRow } from "./broadcast-rows";
import { enterSuggestedResult } from "./folder-api";

const POLL_MS = 4_000;

export function BroadcastResultNotices({ tournamentId }: { tournamentId: string }) {
  const t = useTranslations("broadcast");
  const router = useRouter();
  const [games, setGames] = useState<GameRow[]>([]);
  const known = useRef<string | null>(null);
  const [entering, setEntering] = useState(false);

  const read = useCallback(async (signal?: AbortSignal) => {
    const r = await apiFetch<GameRow[]>(`/api/tournaments/${tournamentId}/broadcast/games`, { cache: "no-store", signal, errorBody: "skip" });
    if (!r.ok) return;
    setGames(r.data);
    // A result the broadcast entered: the pairings on show follow.
    const entered = r.data.map((g) => `${g.id}${g.official ?? ""}${g.phase}`).join();
    if (known.current !== null && known.current !== entered) resultsChanged();
    known.current = entered;
  }, [tournamentId]);
  useEffect(() => {
    const abort = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    const poll = async () => {
      await read(abort.signal).catch(() => undefined);
      if (!abort.signal.aborted) timer = setTimeout(poll, POLL_MS);
    };
    void poll();
    return () => {
      abort.abort();
      clearTimeout(timer);
    };
  }, [read]);

  const suggested = games.filter((g) => g.entry !== null);
  const differing = games.filter((g) => g.resultTag && g.official && g.official !== g.resultTag);
  if (suggested.length === 0 && differing.length === 0) return null;
  const enter = async (game: GameRow) => {
    setEntering(true);
    try {
      const r = await enterSuggestedResult(tournamentId, game.roundNumber, game.entry!);
      if (!r.ok) {
        toast.error(r.error ?? t("resultEnterFailed"));
        return;
      }
      toast.success(t("resultEntered"));
      await read();
      router.refresh();
    } catch {
      toast.error(t("resultEnterFailed"));
    } finally {
      setEntering(false);
    }
  };
  const named = (g: GameRow) => `${t("colRound")} ${g.roundNumber}${g.venueBoard === null ? "" : `, ${t("colBoard")} ${g.venueBoard}`}: ${g.whiteName ?? "?"} – ${g.blackName ?? "?"}`;
  return (
    <section role="status" className="bg-panel space-y-2 text-sm print:hidden" style={{ padding: 12 }} data-testid="broadcast-result-notices">
      {suggested.length > 0 && (
        <>
          <h3 className="font-semibold">{t("noticeSuggested", { count: suggested.length })}</h3>
          <ul className="space-y-1">
            {suggested.map((g) => (
              <li key={g.id} className="flex flex-wrap items-center gap-2">
                {named(g)}
                <Button size="sm" variant="outline" disabled={entering} onClick={() => void enter(g)}>
                  {t("enterResult", { result: g.resultTag ?? "" })}
                </Button>
              </li>
            ))}
          </ul>
        </>
      )}
      {differing.length > 0 && (
        <>
          <h3 className="font-semibold text-destructive">{t("noticeDiffers", { count: differing.length })}</h3>
          <ul className="space-y-1">
            {differing.map((g) => (
              <li key={g.id}>
                {named(g)} · PGN {g.resultTag}. {t("resultDiffers", { official: g.official === "other" ? "0-0" : g.official! })}
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
