"use client";

import { useEffect } from "react";

/** The round a pairing view has on show, for the page's buttons outside the view. */
const shown = new Map<string, number>();

export function useShowsRound(tournamentId: string, round: number | null | undefined): void {
  useEffect(() => {
    if (round == null) return;
    shown.set(tournamentId, round);
    return () => void shown.delete(tournamentId);
  }, [tournamentId, round]);
}

export const roundOnShow = (tournamentId: string): number | undefined => shown.get(tournamentId);
