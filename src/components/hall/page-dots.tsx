import { pj } from "./projector-design";

/** Which of several pages is on show. */
export function PageDots({ count, page }: { count: number; page: number }) {
  if (count < 2) return null;
  return (
    <div aria-hidden="true" style={{ position: "absolute", insetInlineStart: "50%", transform: "translateX(-50%)", bottom: "-1.1vh", display: "flex", gap: "0.6vh" }}>
      {Array.from({ length: count }, (_, i) => (
        <span key={i} style={{ width: i === page ? "3vh" : "1vh", height: "0.7vh", borderRadius: "1vh", background: i === page ? pj.accent : pj.rule, transition: "width 0.4s" }} />
      ))}
    </div>
  );
}
