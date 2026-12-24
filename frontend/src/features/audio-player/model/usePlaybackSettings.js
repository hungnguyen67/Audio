import { useCallback, useEffect, useMemo } from "react";
import { STORAGE_KEYS, usePersistentState } from "../../../shared/lib/storage";
import { DEFAULT_VOICE } from "../config";

/** Voice, speeds and volume are persisted and synchronized with the shared audio element. */
export function usePlaybackSettings(audio) {
  const [voice, setVoice] = usePersistentState(STORAGE_KEYS.voice, DEFAULT_VOICE);
  const [speed, setSpeed] = usePersistentState(STORAGE_KEYS.playbackRate, 1);
  const [generateRate, setGenerateRate] = usePersistentState(STORAGE_KEYS.generateRate, 1);
  const [volume, setVolume] = usePersistentState(STORAGE_KEYS.volume, 1);

  useEffect(() => {
    if (voice !== DEFAULT_VOICE) setVoice(DEFAULT_VOICE);
  }, [setVoice, voice]);

  useEffect(() => {
    // defaultPlaybackRate: swapping `src` resets playbackRate to this value.
    audio.defaultPlaybackRate = speed;
    audio.playbackRate = speed;
  }, [audio, speed]);

  useEffect(() => {
    audio.volume = volume;
  }, [audio, volume]);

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
      if (untouched(STORAGE_KEYS.volume) && Number.isFinite(saved.volume)) {
        setVolume(saved.volume);
      }
    },
    [setSpeed, setVolume],
  );

  return useMemo(
    () => ({
      voice,
      speed,
      generateRate,
      volume,
      setVoice,
      setSpeed,
      setGenerateRate,
      setVolume,
      apply,
    }),
    [voice, speed, generateRate, volume, setVoice, setSpeed, setGenerateRate, setVolume, apply],
  );
}
