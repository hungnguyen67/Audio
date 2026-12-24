/**
 * Cover art without assets: one hue per story paints the card, the player cover
 * and the artwork in the dialogs. The hue follows the story's place in the
 * library, so a shelf of stories still reads as separate titles while every
 * cover stays a single colour, mixed for a dark surface.
 */
const HUES = [8, 210, 286, 168, 44, 330];

export function coverStyle(index = 0) {
  const hue = HUES[Math.abs(index) % HUES.length];
  return { "--art-a": hue };
}
