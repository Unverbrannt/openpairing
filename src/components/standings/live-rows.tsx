"use client";

import { useLayoutEffect, useRef, type CSSProperties, type ReactNode, type RefObject } from "react";

const MOVE_MS = 450;
const MARK_MS = 1_600;

/**
 * Rows marked `data-live-row="<id>"` inside `box` glide to their new place
 * and light up briefly when what they say has changed. With reduced motion
 * they do not glide.
 */
export function useLiveRows(box: RefObject<HTMLElement | null>) {
  const seen = useRef(new Map<string, { top: number; text: string }>());
  useLayoutEffect(() => {
    const root = box.current;
    if (!root) return;
    const origin = root.getBoundingClientRect().top;
    const still = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
    const before = seen.current;
    const now = new Map<string, { top: number; text: string }>();
    for (const row of Array.from(root.querySelectorAll<HTMLElement>("[data-live-row]"))) {
      const id = row.dataset.liveRow!;
      const at = { top: row.getBoundingClientRect().top - origin, text: row.textContent ?? "" };
      now.set(id, at);
      const was = before.get(id);
      if (!was || typeof row.animate !== "function") continue;
      if (!still && Math.abs(was.top - at.top) > 1) row.animate([{ transform: `translateY(${was.top - at.top}px)` }, { transform: "none" }], { duration: MOVE_MS, easing: "ease-in-out" });
      if (was.text !== at.text) row.animate([{ backgroundColor: "color-mix(in srgb, var(--bg-info) 22%, transparent)" }, { backgroundColor: "transparent" }], { duration: MARK_MS, easing: "ease-out" });
    }
    seen.current = now;
  });
}

export function LiveRows({ children, className, style, testId }: { children: ReactNode; className?: string; style?: CSSProperties; testId?: string }) {
  const box = useRef<HTMLDivElement>(null);
  useLiveRows(box);
  return (
    <div ref={box} className={className} style={style} data-testid={testId}>
      {children}
    </div>
  );
}
