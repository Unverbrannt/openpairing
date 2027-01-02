"use client";

import { useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import { apiFetch } from "@/lib/client/api-fetch";

const EVERY_MS = 2_000;
/** After an answer that did not come: the connection is given time. */
const AGAIN_MS = 5_000;

/**
 * Asks `url` whether anything changed and calls `onChange` when it did.
 * `version`: what is on show; null = the first answer counts as that. Back
 * from the background or offline it asks at once. Without a `url` it is off.
 */
export function useLiveVersion(url: string | null, version: string | null, onChange: () => void) {
  const last = useRef(version);
  const changed = useRef(onChange);
  useEffect(() => {
    last.current = version ?? last.current;
  }, [version]);
  useEffect(() => {
    changed.current = onChange;
  });

  useEffect(() => {
    if (!url) return;
    const ctrl = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    let asking = false;
    const ask = async () => {
      clearTimeout(timer);
      if (asking || ctrl.signal.aborted) return;
      if (document.visibilityState !== "visible") return;
      asking = true;
      let next = EVERY_MS;
      try {
        const res = await apiFetch<{ version?: string }>(url, { cache: "no-store", signal: ctrl.signal, errorBody: "skip" });
        if (!res.ok) next = AGAIN_MS;
        else if (typeof res.data.version === "string" && res.data.version !== last.current) {
          const first = last.current === null;
          last.current = res.data.version;
          if (!first) changed.current();
        }
      } catch {
        next = AGAIN_MS;
      }
      asking = false;
      if (!ctrl.signal.aborted) timer = setTimeout(ask, next);
    };
    timer = setTimeout(ask, EVERY_MS);
    document.addEventListener("visibilitychange", ask);
    window.addEventListener("online", ask);
    return () => {
      ctrl.abort();
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", ask);
      window.removeEventListener("online", ask);
    };
  }, [url]);
}

/** Keeps a server page current; reading it again keeps the search, the filters and the scroll position. */
export function LiveRefresher({ url, version }: { url: string; version: string }) {
  const router = useRouter();
  useLiveVersion(url, version, () => router.refresh());
  return null;
}
