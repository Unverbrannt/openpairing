"use client";

// A board whose pieces glide to where they moved (src/lib/broadcast/board-motion.ts).
// Without animations in the system's settings it changes at once.

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { moveOn, stepOn, stillAt } from "@/lib/broadcast/board-motion";
import { FenDiagram, type FenDiagramProps } from "./fen-diagram";
import { PIECE_VIEWBOX_SIZE } from "./piece-paths";

const still = () => document.hidden || window.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true;
const useBeforePaint = typeof window === "undefined" ? useEffect : useLayoutEffect;

export function AnimatedBoard({ trail, ...board }: FenDiagramProps & { /** The last positions up to `fen`, oldest first. */ trail?: readonly string[] }) {
  const ref = useRef<HTMLDivElement>(null);
  const [motion, setMotion] = useState(() => stillAt(board.fen));
  if (motion.target !== board.fen) setMotion(moveOn(motion, board.fen, trail));

  useBeforePaint(() => {
    if (motion.slides.length === 0 && motion.next.length === 0) return;
    const quiet = still();
    const running = quiet
      ? []
      : motion.slides.flatMap(({ from, to }) => {
          const piece = ref.current?.querySelector<SVGGElement>(`[data-square="${to}"] > g`);
          const dx = (from.charCodeAt(0) - to.charCodeAt(0)) * PIECE_VIEWBOX_SIZE;
          const dy = (Number(to[1]) - Number(from[1])) * PIECE_VIEWBOX_SIZE;
          const a = piece?.animate?.([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: "translate(0, 0)" }], { duration: motion.ms, easing: "ease-in-out" });
          return a ? [a] : [];
        });
    const timer = motion.next.length === 0 ? null : setTimeout(() => setMotion((m) => (quiet ? stillAt(m.target) : stepOn(m))), quiet ? 0 : motion.ms);
    return () => {
      if (timer) clearTimeout(timer);
      running.forEach((a) => a.cancel());
    };
  }, [motion]);

  const between = motion.shown !== motion.target;
  return (
    <div ref={ref} style={{ width: "100%", lineHeight: 0 }}>
      <FenDiagram {...board} fen={motion.shown} raised={motion.slides.map((s) => s.to)} highlightSquares={between ? motion.slides.flatMap((s) => [s.from, s.to]) : board.highlightSquares} />
    </div>
  );
}
