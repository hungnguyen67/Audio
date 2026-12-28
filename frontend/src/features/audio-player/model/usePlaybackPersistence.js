import { useCallback, useEffect, useMemo, useRef } from "react";
import { progressApi } from "../../../entities/playback";

const SAVE_INTERVAL_MS = 5000;
const SETTINGS_DEBOUNCE_MS = 500;

/**
 * Persists the listening position + settings to the server:
 * - throttled every 5s while playing, immediate on pause/seek,
 * - debounced when the voice/speed/volume changes,
 * - keepalive when leaving the page.
 * Only saves once <audio> really holds the current chapter (loadedChapterIdRef).
 * Settings ride along only when they differ from the last save, so autosaving a position does not
 * rewrite the settings row every 5s.
 */
export function usePlaybackPersistence({ audio, loadedChapterIdRef, settings }) {
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const lastSavedAt = useRef(0);
  const savedSettings = useRef("");

  const save = useCallback(
    ({ keepalive = false } = {}) => {
      const chapterId = loadedChapterIdRef.current;
      if (!chapterId) return;
      const { voice, speed, generateRate, volume } = settingsRef.current;
      lastSavedAt.current = Date.now();
      const signature = `${voice}|${speed}|${generateRate}|${volume}`;
      const body = { positionSeconds: audio.currentTime || 0 };
      if (signature !== savedSettings.current) {
        savedSettings.current = signature;
        body.settings = { voice, playbackRate: speed, generateRate, volume };
      }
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

  const { voice, speed, generateRate, volume } = settings;
  useEffect(() => {
    const timer = setTimeout(() => save(), SETTINGS_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [voice, speed, generateRate, volume, save]);

  return useMemo(() => ({ flush: () => save({ keepalive: true }) }), [save]);
}
