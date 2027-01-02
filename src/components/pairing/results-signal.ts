"use client";

// One signal inside a browser tab: results of this tournament were entered
// somewhere else (a live board, another computer). Who has them on show reads
// them again.

import { useEffect, useRef } from "react";

const followers = new Set<() => void>();

export const resultsChanged = () => followers.forEach((follow) => follow());

export function useResultsChanged(follow: () => void) {
  const latest = useRef(follow);
  useEffect(() => {
    latest.current = follow;
  });
  useEffect(() => {
    const on = () => latest.current();
    followers.add(on);
    return () => void followers.delete(on);
  }, []);
}
