import { createContext, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { audioApi, progressApi } from "../../../entities/playback";
import { useStories, useStory, lastListened } from "../../../entities/story";
import { STORAGE_KEYS, usePersistentState } from "../../../shared/lib/storage";
import { resolveAudioUrl, waitForAudioUrl } from "../lib/audioJob";
import { IDLE_STATUS } from "../config";
import { usePlaybackPersistence } from "./usePlaybackPersistence";
import { usePlaybackSettings } from "./usePlaybackSettings";

export const PlayerContext = createContext(null);

const AUTO_NEXT_DELAY_MS = 700;

// A chapter saved this close to its start is not worth resuming; one saved this close to its end
// was finished, so it replays from the first word.
const RESUME_FLOOR_SECONDS = 5;
const RESUME_TAIL_SECONDS = 10;

// Bumping the marker retires anything cached under the old policy. The URL then stays stable: the
// server revalidates it with the row's content hash on every play, so a replay is a 304 instead of
// downloading the whole chapter again.
const AUDIO_CACHE_MARKER = "?v=2";

async function loadAndPlay(audio, url, resumeAt, signal, marker = AUDIO_CACHE_MARKER) {
  if (!url) throw new Error("This chapter has no audio source.");
  audio.src = `${url}${marker}`;
  // The position can only be restored once the element knows how long the chapter is, and the
  // listener is dropped by hand so a failed attempt cannot seek the chapter played after it.
  const seek = () => {
    const duration = Number.isFinite(audio.duration) ? audio.duration : 0;
    const skip =
      resumeAt < RESUME_FLOOR_SECONDS || (duration > 0 && duration - resumeAt < RESUME_TAIL_SECONDS);
    audio.currentTime = skip ? 0 : Math.min(resumeAt, duration - 1);
  };
  if (resumeAt > 0) audio.addEventListener("loadedmetadata", seek, { once: true });
  try {
    await audio.play();
  } catch (error) {
    audio.removeEventListener("loadedmetadata", seek);
    if (signal.aborted || error.name === "AbortError") return false;
    throw error;
  }
  return !signal.aborted;
}

// Browser audio errors are long and developer-facing; the rail only has room for one line.
function statusFor(error) {
  const text = `${error?.name ?? ""} ${error?.message ?? ""}`.trim();
  if (/NotAllowedError|didn't interact|autoplay/i.test(text)) {
    return "Tap play to start this chapter.";
  }
  return text ? text.split("\n")[0].slice(0, 120) : "Audio could not start.";
}

export function PlayerProvider({ children }) {
  // One <audio> for the whole app, kept outside the DOM so a route change never unmounts it.
  const audio = useMemo(() => new Audio(), []);
  // Reopening the app puts the last chapter back in the rail, paused, so one press continues it.
  const [current, setCurrent] = useState(null);
  const [loaded, setLoaded] = useState(false); // the <audio> really holds `current`
  const [status, setStatus] = useState(IDLE_STATUS);
  const [isPlaying, setIsPlaying] = useState(false);
  // The rail can be put away, and that choice outlives a reload: a rejected player must not come
  // back on its own. Only an explicit play or the topbar's player button brings it back.
  const [railOpen, setRailOpen] = usePersistentState(STORAGE_KEYS.railOpen, true);
  // The speed the loaded file is read at. The element divides the listening speed by it, so a
  // chapter is stretched by the browser only for what the four available readings cannot cover.
  const [renderRate, setRenderRate] = useState(1);
  const settings = usePlaybackSettings(audio, renderRate);

  const story = useStory(current?.storyId);
  const chapter = story?.chapters.find((item) => item.id === current?.chapterId) ?? null;
  const { items: stories, refresh: refreshStories } = useStories();

  const requestRef = useRef(null);
  const nextTimerRef = useRef(null);
  const loadedChapterIdRef = useRef(null);
  const persistence = usePlaybackPersistence({ audio, loadedChapterIdRef });

  const latest = useRef({});
  latest.current = { story, current, settings };

  const cancelPending = useCallback(() => {
    requestRef.current?.abort();
    clearTimeout(nextTimerRef.current);
  }, []);

  const play = useCallback(
    async (storyId, target) => {
      if (!/^[a-f0-9]{32}$/.test(target?.id ?? "")) {
        setStatus("Invalid chapter id. Reload the chapter list.");
        return false;
      }

      persistence.flush(); // save the current position before switching
      cancelPending();
      setRailOpen(true); // playing something always means the player is on screen
      const controller = new AbortController();
      requestRef.current = controller;
      const { signal } = controller;

      audio.pause();
      loadedChapterIdRef.current = null;
      setLoaded(false);
      setCurrent({ storyId, chapterId: target.id });
      setStatus("Checking the audio...");

      const started = (ok) => {
        if (ok) {
          loadedChapterIdRef.current = target.id;
          setLoaded(true);
          setStatus("");
        }
        return ok;
      };

      try {
        const saved = await progressApi.getPlaybackState(target.id);
        signal.throwIfAborted();
        latest.current.settings.apply(saved);
        // The server picks the reading that matches this listening speed; asking for anything else
        // would book a second copy of the chapter and stretch it anyway.
        const rate = Number(saved.renderRate) > 0 ? Number(saved.renderRate) : latest.current.settings.generateRate;
        setRenderRate(rate);
        const source = await resolveAudioUrl(target.id, saved.voice, rate, {
          signal,
        });
        if (source.jobId) {
          setStatus("Generating audio...");
          const url = await waitForAudioUrl(source.jobId, {
            signal,
            onProgress: (progress) => {
              setStatus(`Chapter ${target.number} · ${progress}`);
            },
            onJobNotFound: () => audioApi.createJob(target.id, saved.voice, rate),
          });
          signal.throwIfAborted();
          // Making the audio is not the same as asking to hear it: the chapter is armed and the
          // user presses play when they want it.
          refreshStories(); // the list still says "No audio yet" for this chapter
          setStatus("Audio ready. Press play to start this chapter.");
          return !!url;
        }
        setStatus("Loading the chapter...");
        try {
          return started(await loadAndPlay(audio, source.url, saved.positionSeconds, signal));
        } catch (error) {
          // Switching fast can leave the element holding a source it refuses to read. Fetching it
          // once more under a new marker is exactly what a second click does, so do it here.
          if (error?.name !== "NotSupportedError" || signal.aborted) throw error;
          setStatus("Reconnecting the audio...");
          return started(
            await loadAndPlay(
              audio,
              source.url,
              saved.positionSeconds,
              signal,
              `${AUDIO_CACHE_MARKER}&r=1`,
            ),
          );
        }
      } catch (error) {
        if (!signal.aborted) setStatus(statusFor(error));
        return false;
      }
    },
    [audio, cancelPending, persistence, refreshStories],
  );

  const stop = useCallback(() => {
    persistence.flush();
    cancelPending();
    audio.pause();
    audio.removeAttribute("src");
    audio.load();
    loadedChapterIdRef.current = null;
    setLoaded(false);
    setCurrent(null);
    setStatus(IDLE_STATUS);
  }, [audio, cancelPending, persistence]);

  const seekBy = useCallback(
    (seconds) => {
      const duration = Number.isFinite(audio.duration) ? audio.duration : 0;
      const seekEnd = duration || (audio.seekable.length ? audio.seekable.end(audio.seekable.length - 1) : 0);
      if (seekEnd <= 0) return;
      audio.currentTime = Math.min(seekEnd, Math.max(0, audio.currentTime + seconds));
    },
    [audio],
  );

  // Putting the rail away is also a stop: the position is saved, the sound ends, and the chapter
  // stays loaded so reopening the rail lands exactly where it was.
  const closeRail = useCallback(() => {
    persistence.flush();
    audio.pause();
    setRailOpen(false);
  }, [audio, persistence]);

  const openRail = useCallback(() => setRailOpen(true), []);

  const changeVoice = useCallback((value) => {
    if (value === latest.current.settings.voice) return;
    latest.current.settings.setVoice(value);
    if (latest.current.current) setStatus("Voice changed. Tap a chapter to listen again.");
  }, []);

  // The rail reopens where listening actually stopped: the position the server saved, so a restart, a
  // different port or another machine all arm the same chapter. Once, and only while nothing is on
  // air — a chapter the listener picked must never be overwritten by a slower read of the library.
  const hydrated = useRef(false);
  useEffect(() => {
    if (hydrated.current || current || !stories.length) return;
    hydrated.current = true;
    setCurrent(lastListened(stories));
  }, [current, stories]);

  // A chapter can be deleted, or its audio can fail on the server, while the player still holds
  // it. Drop it then — but a list refresh that momentarily reports no URL must not cut the sound.
  useEffect(() => {
    if (!current || !loaded) return;
    if (!chapter || chapter.audioState === "error") stop();
  }, [current, loaded, chapter, stop]);

  useEffect(() => {
    const onPlay = () => setIsPlaying(true);
    const onPause = () => setIsPlaying(false);
    audio.addEventListener("play", onPlay);
    audio.addEventListener("pause", onPause);
    return () => {
      audio.removeEventListener("play", onPlay);
      audio.removeEventListener("pause", onPause);
    };
  }, [audio]);

  useEffect(() => {
    const onEnded = () => {
      const { story: currentStory, current: now } = latest.current;
      if (!currentStory || !now) return;
      const index = currentStory.chapters.findIndex((item) => item.id === now.chapterId);
      const next = index >= 0 ? currentStory.chapters[index + 1] : null;
      if (!next) {
        setStatus("Finished the whole book");
        return;
      }
      setStatus("Done, moving on to the next chapter...");
      clearTimeout(nextTimerRef.current);
      nextTimerRef.current = setTimeout(() => play(now.storyId, next), AUTO_NEXT_DELAY_MS);
    };
    const onError = () => {
      if (audio.getAttribute("src")) {
        setStatus("Could not play the audio. Reload the page and pick the chapter again.");
      }
    };
    audio.addEventListener("ended", onEnded);
    audio.addEventListener("error", onError);
    return () => {
      audio.removeEventListener("ended", onEnded);
      audio.removeEventListener("error", onError);
    };
  }, [audio, play]);

  const value = useMemo(
    () => ({
      audio,
      current,
      chapter,
      loaded,
      status,
      settings,
      isPlaying,
      railOpen,
      play,
      stop,
      seekBy,
      changeVoice,
      closeRail,
      openRail,
    }),
    [
      audio,
      current,
      chapter,
      loaded,
      status,
      settings,
      isPlaying,
      railOpen,
      play,
      stop,
      seekBy,
      changeVoice,
      closeRail,
      openRail,
    ],
  );

  return <PlayerContext.Provider value={value}>{children}</PlayerContext.Provider>;
}
