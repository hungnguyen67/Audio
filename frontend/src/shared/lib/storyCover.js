/**
 * Cover art without assets: a stable duotone per story id paints the same
 * gradient on the library card and on the player rail, so a story keeps a
 * recognisable colour wherever it appears.
 *
 * The six pairs are picked from the app's dark ramp on purpose — a raw hue
 * rotation would eventually land on a muddy yellow-green that fights the UI.
 */
const COVERS = [
  ["#7c2b3a", "#2a1116"], // oxblood
  ["#2f3d5c", "#131825"], // slate
  ["#4b3a24", "#1c1710"], // amber
  ["#2c4a3f", "#121e1a"], // pine
  ["#46305a", "#1a1222"], // plum
  ["#33414c", "#141a1f"], // graphite
];

export function coverHue(id = "") {
  let hash = 0;
  for (let index = 0; index < id.length; index += 1) {
    hash = (hash * 31 + id.charCodeAt(index)) % 9973;
  }
  return hash % COVERS.length;
}

export function coverStyle(id = "") {
  const [from, to] = COVERS[coverHue(id)];
  return { "--a": from, "--b": to };
}
