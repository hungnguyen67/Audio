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

async function loadAndPlay(audio, url, startAt, signal) {
  audio.src = `${url}?t=${Date.now()}`;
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

export function PlayerProvider({ children }) {
  // Một <audio> duy nhất cho cả app, không gắn vào DOM → không bị unmount khi đổi route.
  const audio = useMemo(() => new Audio(), []);
  const [current, setCurrent] = useState(null); // { storyId, chapterId }
  const [status, setStatus] = useState(IDLE_STATUS);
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
        setStatus("Mã chương không hợp lệ. Hãy tải lại danh sách chương.");
        return false;
      }

      persistence.flush(); // lưu vị trí chương đang nghe trước khi chuyển
      cancelPending();
      const controller = new AbortController();
      requestRef.current = controller;
      const { signal } = controller;

      audio.pause();
      loadedChapterIdRef.current = null;
      setCurrent({ storyId, chapterId: target.id });
      progressApi.saveStoryProgress(storyId, target).catch(() => {});
      setStatus("Đang kiểm tra audio...");

      try {
        const saved = await progressApi.getPlaybackState(target.id);
        signal.throwIfAborted();
        latest.current.settings.apply(saved);
        const source = await resolveAudioUrl(target.id, saved.voice, { signal });
        const requestedPosition = typeof options.positionSeconds === "function"
          ? options.positionSeconds()
          : options.positionSeconds;
        const startAt = Number.isFinite(requestedPosition)
          ? Math.max(0, requestedPosition)
          : saved.positionSeconds || 0;
        if (source.jobId) {
          setStatus("Đang tạo audio, chờ hoàn tất mới phát...");
          const url = await waitForAudioUrl(source.jobId, {
            signal,
            onProgress: (progress) => {
              setStatus(`Chương ${target.number} · ${progress}`);
            },
            onJobNotFound: () => audioApi.createJob(target.id, saved.voice),
          });
          signal.throwIfAborted();
          setStatus("Đã tạo xong audio. Đang phát...");
          const started = await loadAndPlay(audio, url, startAt, signal);
          if (started) loadedChapterIdRef.current = target.id;
          return started;
        } else {
          setStatus("Đang phát toàn bộ tập...");
          const started = await loadAndPlay(audio, source.url, startAt, signal);
          if (started) loadedChapterIdRef.current = target.id;
          return started;
        }
      } catch (error) {
        if (!signal.aborted) setStatus(error.message);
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
    latest.current.settings.setVoice(value);
    if (latest.current.current) setStatus("Giọng thay đổi. Nhấn vào chương để nghe lại.");
  }, []);

  useEffect(() => {
    const onEnded = () => {
      const { story: currentStory, current: now } = latest.current;
      if (!currentStory || !now) return;
      const index = currentStory.chapters.findIndex((item) => item.id === now.chapterId);
      const next = index >= 0 ? currentStory.chapters[index + 1] : null;
      if (!next) {
        setStatus("Đã nghe hết truyện");
        return;
      }
      setStatus("Đã xong, đang chuyển chương tiếp...");
      clearTimeout(nextTimerRef.current);
      nextTimerRef.current = setTimeout(() => play(now.storyId, next), AUTO_NEXT_DELAY_MS);
    };
    const onError = () => {
      if (audio.getAttribute("src")) {
        setStatus("Không thể phát audio. Hãy tải lại trang và chọn lại chương.");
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
      play,
      stop,
      seekBy,
      changeVoice,
    }),
    [audio, current, chapter, status, settings, play, stop, seekBy, changeVoice],
  );

  return <PlayerContext.Provider value={value}>{children}</PlayerContext.Provider>;
}
