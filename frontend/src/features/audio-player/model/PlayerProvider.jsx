import { createContext, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useDispatch, useSelector } from "react-redux";
import { audioApi, progressApi } from "../../../entities/playback";
import { fetchStories, selectStoryById } from "../../../entities/story";
import { readLastPlayed, rememberLastPlayed } from "../../../shared/lib/storage";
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

async function loadAndPlay(audio, url, resumeAt, signal) {
  audio.src = `${url}${AUDIO_CACHE_MARKER}`;
  if (resumeAt > 0) {
    audio.addEventListener(
      "loadedmetadata",
      () => {
        const duration = Number.isFinite(audio.duration) ? audio.duration : 0;
        const skip = resumeAt < RESUME_FLOOR_SECONDS || (duration > 0 && duration - resumeAt < RESUME_TAIL_SECONDS);
        audio.currentTime = skip ? 0 : Math.min(resumeAt, duration - 1);
      },
      { once: true },
    );
  }
  try {
    await audio.play();
  } catch (error) {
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
  const [current, setCurrent] = useState(readLastPlayed);
  const [loaded, setLoaded] = useState(false); // the <audio> really holds `current`
  const [status, setStatus] = useState(IDLE_STATUS);
  const [isPlaying, setIsPlaying] = useState(false);
  const settings = usePlaybackSettings(audio);

  const story = useSelector(selectStoryById(current?.storyId));
  const chapter = story?.chapters.find((item) => item.id === current?.chapterId) ?? null;
  const dispatch = useDispatch();

  const requestRef = useRef(null);
  const nextTimerRef = useRef(null);
  const loadedChapterIdRef = useRef(null);
  const persistence = usePlaybackPersistence({ audio, loadedChapterIdRef, settings });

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
          rememberLastPlayed(storyId, target.id, target.number);
          setStatus("");
        }
        return ok;
      };

      try {
        const saved = await progressApi.getPlaybackState(target.id);
        signal.throwIfAborted();
        latest.current.settings.apply(saved);
        const source = await resolveAudioUrl(target.id, saved.voice, latest.current.settings.generateRate, {
          signal,
        });
        if (source.jobId) {
          setStatus("Generating audio...");
          const url = await waitForAudioUrl(source.jobId, {
            signal,
            onProgress: (progress) => {
              setStatus(`Chapter ${target.number} · ${progress}`);
            },
            onJobNotFound: () =>
              audioApi.createJob(target.id, saved.voice, latest.current.settings.generateRate),
          });
          signal.throwIfAborted();
          // Making the audio is not the same as asking to hear it: the chapter is armed and the
          // user presses play when they want it.
          rememberLastPlayed(storyId, target.id, target.number);
          dispatch(fetchStories()); // the list still says "No audio yet" for this chapter
          setStatus("Audio ready. Press play to start this chapter.");
          return !!url;
        }
        setStatus("Loading the chapter...");
        return started(await loadAndPlay(audio, source.url, saved.positionSeconds, signal));
      } catch (error) {
        if (!signal.aborted) setStatus(statusFor(error));
        return false;
      }
    },
    [audio, cancelPending, persistence, dispatch],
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

  const changeVoice = useCallback((value) => {
    if (value === latest.current.settings.voice) return;
    latest.current.settings.setVoice(value);
    if (latest.current.current) setStatus("Voice changed. Tap a chapter to listen again.");
  }, []);

  // A chapter can lose its audio, or be deleted, while the player still holds it. Drop it rather
  // than leave a row frozen on Pause with nothing behind the button.
  useEffect(() => {
    if (!current || !loaded) return;
    if (!chapter?.audioUrl) stop();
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
      play,
      stop,
      seekBy,
      changeVoice,
    }),
    [audio, current, chapter, loaded, status, settings, isPlaying, play, stop, seekBy, changeVoice],
  );

  return <PlayerContext.Provider value={value}>{children}</PlayerContext.Provider>;
}
