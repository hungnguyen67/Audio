/**
 * Cover art without assets: a stable duotone per story id paints the card, the
 * player cover and the glow behind the stage, so one story keeps one colour.
 *
 * Hues are kept in the 36–58% lightness band the design asks for, which is what
 * keeps white text and the 22% glow legible on top of them.
 */
const COVERS = [
  [172, 206], // sea
  [24, 340], // ember
  [286, 212], // dusk
  [48, 16], // amber
  [210, 258], // indigo
  [330, 300], // plum
];

export function coverHue(id = "") {
  let hash = 0;
  for (let index = 0; index < id.length; index += 1) {
    hash = (hash * 31 + id.charCodeAt(index)) % 9973;
  }
  return hash % COVERS.length;
}

export function coverStyle(id = "") {
  const [a, b] = COVERS[coverHue(id)];
  return {
    "--a": `hsl(${a} 62% 44%)`,
    "--b": `hsl(${b} 60% 18%)`,
    "--art-a": a,
    "--art-b": b,
  };
}
