import { createContext, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSelector } from "react-redux";
import { audioApi, progressApi } from "../../../entities/playback";
import { selectStoryById } from "../../../entities/story";
import { resolveAudioUrl, waitForAudioUrl } from "../lib/audioJob";
import { IDLE_STATUS } from "../config";
import { usePlaybackPersistence } from "./usePlaybackPersistence";
import { usePlaybackSettings } from "./usePlaybackSettings";

export const PlayerContext = createContext(null);

const AUTO_NEXT_DELAY_MS = 700;

// Bumping the marker retires anything cached under the old policy. The URL then stays stable: the
// server revalidates it with the row's content hash on every play, so a replay is a 304 instead of
// downloading the whole chapter again.
const AUDIO_CACHE_MARKER = "?v=2";

async function loadAndPlay(audio, url, startAt, signal) {
  audio.src = `${url}${AUDIO_CACHE_MARKER}`;
  if (startAt > 0) {
    audio.addEventListener(
      "loadedmetadata",
      () => {
        audio.currentTime = startAt;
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
  const [current, setCurrent] = useState(null); // { storyId, chapterId }
  const [status, setStatus] = useState(IDLE_STATUS);
  const [isPlaying, setIsPlaying] = useState(false);
  const settings = usePlaybackSettings(audio);

  const story = useSelector(selectStoryById(current?.storyId));
  const chapter = story?.chapters.find((item) => item.id === current?.chapterId) ?? null;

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
    async (storyId, target, options = {}) => {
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
      setCurrent({ storyId, chapterId: target.id });
      progressApi.saveStoryProgress(storyId, target).catch(() => {});
      setStatus("Checking the audio...");

      try {
        const saved = await progressApi.getPlaybackState(target.id);
        signal.throwIfAborted();
        latest.current.settings.apply(saved);
        const source = await resolveAudioUrl(target.id, saved.voice, latest.current.settings.generateRate, {
          signal,
        });
        const requestedPosition = typeof options.positionSeconds === "function"
          ? options.positionSeconds()
          : options.positionSeconds;
        // A chapter always starts at its first word. Silently resuming at the last saved second
        // is what made a replayed chapter sound like its opening had been cut off.
        const startAt = Number.isFinite(requestedPosition) ? Math.max(0, requestedPosition) : 0;
        if (source.jobId) {
          setStatus("Generating audio, playback starts as soon as it is ready...");
          const url = await waitForAudioUrl(source.jobId, {
            signal,
            onProgress: (progress) => {
              setStatus(`Chapter ${target.number} · ${progress}`);
            },
            onJobNotFound: () =>
              audioApi.createJob(target.id, saved.voice, latest.current.settings.generateRate),
          });
          signal.throwIfAborted();
          setStatus("Audio ready. Playing...");
          const started = await loadAndPlay(audio, url, startAt, signal);
          if (started) {
            loadedChapterIdRef.current = target.id;
            setStatus("");
          }
          return started;
        } else {
          setStatus("Loading the chapter...");
          const started = await loadAndPlay(audio, source.url, startAt, signal);
          if (started) {
            loadedChapterIdRef.current = target.id;
            setStatus("");
          }
          return started;
        }
      } catch (error) {
        if (!signal.aborted) setStatus(statusFor(error));
        return false;
      }
    },
    [audio, cancelPending, persistence],
  );

  const stop = useCallback(() => {
    persistence.flush();
    cancelPending();
    audio.pause();
    audio.removeAttribute("src");
    audio.load();
    loadedChapterIdRef.current = null;
    setCurrent(null);
    setStatus(IDLE_STATUS);
  }, [audio, cancelPending, persistence]);

  const seekBy = useCallback(
    (seconds) => {
      const progressive = audio.src.startsWith("blob:");
      let seekStart = 0;
      let seekEnd = Number.isFinite(audio.duration) ? audio.duration : 0;
      if (progressive && audio.buffered.length) {
        seekStart = audio.buffered.start(0);
        seekEnd = audio.buffered.end(audio.buffered.length - 1);
      } else if (!seekEnd && audio.seekable.length) {
        seekEnd = audio.seekable.end(audio.seekable.length - 1);
      }
      if (seekEnd <= 0) return;
      audio.currentTime = Math.min(seekEnd, Math.max(seekStart, audio.currentTime + seconds));
    },
    [audio],
  );

  const changeVoice = useCallback((value) => {
    if (value === latest.current.settings.voice) return;
    latest.current.settings.setVoice(value);
    if (latest.current.current) setStatus("Voice changed. Tap a chapter to listen again.");
  }, []);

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
      status,
      settings,
      isPlaying,
      play,
      stop,
      seekBy,
      changeVoice,
    }),
    [audio, current, chapter, status, settings, isPlaying, play, stop, seekBy, changeVoice],
  );

  return <PlayerContext.Provider value={value}>{children}</PlayerContext.Provider>;
}
