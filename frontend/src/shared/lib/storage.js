import { useCallback, useState } from "react";

export const STORAGE_KEYS = {
  voice: "audio-voice",
  playbackRate: "audio-playback-rate",
  generateRate: "audio-generate-rate",
  volume: "audio-volume",
  importUrl: "audio-story:lastChapterImportUrl",
  lastPlayed: "audio-story:lastChapterPlayed",
};

/** The chapter the app reopens on. Plain JSON helpers: no React, never throw. */
export function readLastPlayed() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEYS.lastPlayed) || "null");
    const valid = saved && typeof saved.storyId === "string" && typeof saved.chapterId === "string";
    return valid ? saved : null;
  } catch {
    return null;
  }
}

/** The episode number rides along: if that chapter is later deleted, the mark moves to its successor. */
export function rememberLastPlayed(storyId, chapterId, number) {
  try {
    localStorage.setItem(STORAGE_KEYS.lastPlayed, JSON.stringify({ storyId, chapterId, number }));
  } catch {
    /* ignore: private mode / quota exceeded */
  }
}

// Keeps the legacy localStorage format (raw strings) so no saved setting is lost.
const codecs = {
  string: (raw) => raw,
  number: (raw) => {
    const value = Number(raw);
    return Number.isFinite(value) ? value : undefined;
  },
  boolean: (raw) => raw === "true",
};

function read(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    if (raw === null) return fallback;
    const value = codecs[typeof fallback](raw);
    return value === undefined ? fallback : value;
  } catch {
    return fallback;
  }
}

/** Type inferred from the default value (string | number | boolean). Accepts a value, never an updater. */
export function usePersistentState(key, fallback) {
  const [value, setValue] = useState(() => read(key, fallback));
  const set = useCallback(
    (next) => {
      setValue(next);
      try {
        localStorage.setItem(key, String(next));
      } catch {
        /* ignore: private mode / quota exceeded */
      }
    },
    [key],
  );
  return [value, set];
}
