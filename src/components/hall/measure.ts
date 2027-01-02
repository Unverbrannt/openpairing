/** The names' widths in em, in the font of the page. */
export function measure(names: string[]): number[] {
  const context = document.createElement("canvas").getContext("2d");
  if (!context) return names.map((n) => n.length * 0.55);
  context.font = `550 100px ${getComputedStyle(document.body).getPropertyValue("--font-geist-sans") || "sans-serif"}`;
  return names.map((n) => context.measureText(n).width / 100);
}
