/**
 * Cover art without assets: a duotone from the studio palette paints the card,
 * the player cover and the glow behind the stage. The colour follows the story's
 * place in the library, so a shelf of stories reads like the design config
 * (ember, sea, dusk, pine...) instead of six random hues.
 */
const COVERS = [
  [8, 340], // ember
  [210, 232], // sea
  [286, 212], // dusk
  [168, 196], // pine
  [44, 18], // amber
  [330, 300], // plum
];

export function coverStyle(index = 0) {
  const [a, b] = COVERS[Math.abs(index) % COVERS.length];
  return {
    "--a": `hsl(${a} 62% 44%)`,
    "--b": `hsl(${b} 60% 18%)`,
    "--art-a": a,
    "--art-b": b,
  };
}
