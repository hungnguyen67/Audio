const GAP = 6;
const EDGE = 8;

/**
 * Where a portalled panel goes for a trigger rect: hung `gap` under the trigger, flipped above it
 * when it would fall off the bottom, then kept `edge` away from the sides. `align` picks the edge
 * of the trigger the panel lines up with. Every floating surface (dropdown, card menu) asks this,
 * so the flip rule is written once.
 */
export function placeBox(rect, { width, height, align = "end", gap = GAP, edge = EDGE }) {
  const left = align === "end" ? rect.right - width : rect.left;
  const below = rect.bottom + gap;
  const above = rect.top - gap - height;
  const fitsBelow = below + height <= window.innerHeight - edge;
  const top = !fitsBelow && above >= edge ? above : below;
  return {
    left: Math.max(edge, Math.min(left, window.innerWidth - width - edge)),
    top: Math.max(edge, top),
  };
}
