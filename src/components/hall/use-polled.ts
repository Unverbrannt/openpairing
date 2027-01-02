"use client";

import { useEffect, useState } from "react";
import { apiFetch } from "@/lib/client/api-fetch";

/** What `url` answers, asked again every `everyMs` while `on`; null = no answer yet. The same answer stays the same object. */
export function usePolled<T>(url: string, on: boolean, everyMs: number): T | null {
  const [answer, setAnswer] = useState<{ url: string; data: T; text: string } | null>(null);
  useEffect(() => {
    if (!on) return;
    let timer: ReturnType<typeof setTimeout>;
    const abort = new AbortController();
    const poll = async () => {
      try {
        const r = await apiFetch<T & { updatedAt?: string }>(url, { cache: "no-store", signal: abort.signal, errorBody: "skip" });
        if (r.ok) {
          const text = JSON.stringify({ ...r.data, updatedAt: undefined });
          setAnswer((before) => (before?.url === url && before.text === text ? before : { url, data: r.data, text }));
        }
      } catch {
        if (abort.signal.aborted) return;
      }
      timer = setTimeout(poll, everyMs);
    };
    void poll();
    return () => {
      abort.abort();
      clearTimeout(timer);
    };
  }, [url, on, everyMs]);
  return answer?.url === url ? answer.data : null;
}
