import { useCallback, useEffect, useMemo, useRef } from "react";
import { progressApi } from "../../../entities/playback";

const SAVE_INTERVAL_MS = 5000;

/**
 * Persists the listening position to the server: throttled every 5s while playing, immediate on
 * pause/seek, keepalive when leaving the page. Only saves once <audio> really holds the current
 * chapter (loadedChapterIdRef). The settings are not repeated here — they have their own writer in
 * usePlaybackSettings, so a drag is one request instead of two.
 */
export function usePlaybackPersistence({ audio, loadedChapterIdRef }) {
  const lastSavedAt = useRef(0);

  const save = useCallback(
    ({ keepalive = false } = {}) => {
      const chapterId = loadedChapterIdRef.current;
      if (!chapterId) return;
      lastSavedAt.current = Date.now();
      const body = { positionSeconds: audio.currentTime || 0 };
      progressApi.savePlaybackState(chapterId, body, { keepalive }).catch(() => {});
    },
    [audio, loadedChapterIdRef],
  );

  useEffect(() => {
    const onTimeUpdate = () => {
      if (Date.now() - lastSavedAt.current >= SAVE_INTERVAL_MS) save();
    };
    const onImmediate = () => save({ keepalive: true });
    audio.addEventListener("timeupdate", onTimeUpdate);
    audio.addEventListener("seeked", onImmediate);
    audio.addEventListener("pause", onImmediate);
    window.addEventListener("pagehide", onImmediate);
    return () => {
      audio.removeEventListener("timeupdate", onTimeUpdate);
      audio.removeEventListener("seeked", onImmediate);
      audio.removeEventListener("pause", onImmediate);
      window.removeEventListener("pagehide", onImmediate);
    };
  }, [audio, save]);

  return useMemo(() => ({ flush: () => save({ keepalive: true }) }), [save]);
}
