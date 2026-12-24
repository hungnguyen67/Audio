/**
 * Cover art without assets: one hue per story paints the card, the player cover
 * and the artwork in the dialogs. The hue follows the story's place in the
 * library, so a shelf of stories still reads as separate titles while every
 * cover stays a single colour, mixed for a dark surface. The ramp stays cool —
 * warm hues go muddy at this lightness and fight the coral accent.
 */
const HUES = [212, 264, 170, 196, 236, 288];

export function coverStyle(index = 0) {
  const hue = HUES[Math.abs(index) % HUES.length];
  return { "--art-a": hue };
}
