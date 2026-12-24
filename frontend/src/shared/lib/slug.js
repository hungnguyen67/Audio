/** Server slug when present, otherwise a stable one derived from the title. */
export function slugOf(story) {
  if (!story) return "";
  if (story.slug) return story.slug;
  return String(story.title ?? "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
}
