import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { STORAGE_KEYS, usePersistentState } from "../../../shared/lib/storage";
import { progressApi } from "../../../entities/playback";
import { DEFAULT_VOICE, SETTINGS_PUSH_MS, settingsSignature } from "../config";

/** Voice, speeds, volume and mute are synchronized with the shared audio element. */
export function usePlaybackSettings(audio, renderRate = 1) {
  const [voice, setVoice] = usePersistentState(STORAGE_KEYS.voice, DEFAULT_VOICE);
  const [speed, setSpeed] = usePersistentState(STORAGE_KEYS.playbackRate, 1);
  const [generateRate, setGenerateRate] = usePersistentState(STORAGE_KEYS.generateRate, 1);
  const [volume, setLevel] = usePersistentState(STORAGE_KEYS.volume, 1);
  // Mute is a session gesture, not a preference: it must never come back on with the app, or the
  // first press of play would be silent for no visible reason.
  const [muted, setMuted] = useState(false);

  useEffect(() => {
    if (voice !== DEFAULT_VOICE) setVoice(DEFAULT_VOICE);
  }, [setVoice, voice]);

  useEffect(() => {
    // The file is already read `renderRate` times faster than normal, so the element carries only the
    // remainder. That keeps `speed` the speed the listener actually hears, and stops a slow reading
    // from being stretched a second time — the smearing that made fast playback sound rough.
    // defaultPlaybackRate: swapping `src` resets playbackRate to this value.
    const stretch = speed / renderRate;
    audio.defaultPlaybackRate = stretch;
    audio.playbackRate = stretch;
    audio.preservesPitch = true;
  }, [audio, speed, renderRate]);

  useEffect(() => {
    audio.volume = volume;
  }, [audio, volume]);

  useEffect(() => {
    audio.muted = muted;
  }, [audio, muted]);

  /**
   * The reading speed decides which cached reading a chapter plays from, so the server has to know
   * it before a chapter is open: its prefetch queue and its "audio ready" flag both read this row.
   * The first push of a page load goes out at once for that reason; every later one waits for the
   * hand to rest, because a slider drag passes through dozens of values and used to be a PUT each.
   */
  const pushed = useRef("");
  useEffect(() => {
    const body = { voice, playbackRate: speed, generateRate, volume };
    const signature = settingsSignature(body);
    if (signature === pushed.current) return;
    const send = () => {
      pushed.current = signature;
      progressApi.saveSettings(body).catch(() => {});
    };
    if (!pushed.current) {
      send();
      return undefined;
    }
    const timer = setTimeout(send, SETTINGS_PUSH_MS);
    return () => clearTimeout(timer);
  }, [voice, speed, generateRate, volume]);

  /** Raising the slider is an audible request, so it also lifts a mute. */
  const setVolume = useCallback(
    (next) => {
      setLevel(next);
      if (next > 0) setMuted(false);
    },
    [setLevel],
  );

  /** The speaker button: silence, or restore the level the slider already holds. */
  const toggleMute = useCallback(() => {
    if (muted || volume === 0) {
      if (volume === 0) setLevel(0.6);
      setMuted(false);
      return;
    }
    setMuted(true);
  }, [muted, volume, setLevel]);

  /**
   * Applies the server-side saved state of one chapter. Speed and volume live in localStorage and
   * are pushed to the server while playing, so this browser's own choice wins: the server value is
   * only a first-run fallback for a profile that never set one.
   */
  const apply = useCallback(
    (saved) => {
      const untouched = (key) => localStorage.getItem(key) === null;
      if (untouched(STORAGE_KEYS.playbackRate) && Number.isFinite(saved.playbackRate)) {
        setSpeed(saved.playbackRate);
      }
      if (untouched(STORAGE_KEYS.generateRate) && Number.isFinite(saved.generateRate)) {
        setGenerateRate(saved.generateRate);
      }
      if (untouched(STORAGE_KEYS.volume) && Number.isFinite(saved.volume)) {
        setVolume(saved.volume);
      }
    },
    [setSpeed, setGenerateRate, setVolume],
  );

  return useMemo(
    () => ({
      voice,
      speed,
      generateRate,
      volume,
      muted,
      setVoice,
      setSpeed,
      setGenerateRate,
      setVolume,
      toggleMute,
      apply,
    }),
    [
      voice,
      speed,
      generateRate,
      volume,
      muted,
      setVoice,
      setSpeed,
      setGenerateRate,
      setVolume,
      toggleMute,
      apply,
    ],
  );
}
