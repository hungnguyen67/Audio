/**
 * Cover photos. The studio paints its covers from the palette, but a story can
 * carry a real photo instead. Photos are square crops kept as data URLs in
 * localStorage, keyed by story id, so replacing one is instant and the library
 * still opens with the photos it had.
 */
import { useSyncExternalStore } from "react";

const KEY = "studio:story-photos:v1";
const listeners = new Set();

function read() {
  try {
    const raw = window.localStorage.getItem(KEY);
    const parsed = raw ? JSON.parse(raw) : null;
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

let photos = read();

function commit(next) {
  try {
    window.localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    return false;
  }
  photos = next;
  for (const listener of listeners) listener();
  return true;
}

export function getStoryPhoto(id) {
  return (id && photos[id]) || "";
}

export function setStoryPhoto(id, dataUrl) {
  return commit({ ...photos, [id]: dataUrl });
}

export function removeStoryPhoto(id) {
  if (!photos[id]) return true;
  const next = { ...photos };
  delete next[id];
  return commit(next);
}

function subscribe(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** The whole shelf of photos; the object is replaced on every write. */
export function useStoryPhotos() {
  return useSyncExternalStore(subscribe, () => photos);
}
