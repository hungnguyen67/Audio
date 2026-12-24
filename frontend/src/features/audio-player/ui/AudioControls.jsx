import { useEffect, useRef, useState } from "react";
import { Pause, Play, RotateCcw, RotateCw } from "lucide-react";
import { usePlayer } from "../model/usePlayer";
import "./audio-player.css";

function useAudioTime(audio) {
  const [time, setTime] = useState({ currentTime: 0, duration: 0, minTime: 0, paused: true, live: false, ready: false });
  useEffect(() => {
    const sync = () => {
      const progressive = audio.src.startsWith("blob:");
      const live = progressive && audio.duration === Infinity;
      let duration = Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : 0;
      const ranges = progressive ? audio.buffered : audio.seekable;
      let minTime = 0;
      if (progressive && ranges.length) {
        minTime = ranges.start(0);
        duration = ranges.end(ranges.length - 1);
      }
      setTime({
        currentTime: audio.currentTime || 0,
        duration,
        minTime,
        paused: audio.paused,
        live: live && duration > 0,
        ready: audio.readyState >= 2,
      });
    };
    const events = [
      "timeupdate",
      "durationchange",
      "progress",
      "loadedmetadata",
      "loadeddata",
      "canplay",
      "playing",
      "waiting",
      "play",
      "pause",
      "emptied",
      "seeked",
    ];
    events.forEach((name) => audio.addEventListener(name, sync));
    sync();
    return () => events.forEach((name) => audio.removeEventListener(name, sync));
  }, [audio]);
  return time;
}

function formatTime(seconds) {
  const total = Math.max(0, Math.floor(seconds));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = String(total % 60).padStart(2, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${s}` : `${m}:${s}`;
}

export function AudioControls() {
  const { audio, seekBy } = usePlayer();
  const { currentTime, duration, minTime, paused, live, ready } = useAudioTime(audio);
  const [seekState, setSeekState] = useState(null);
  const seekingRef = useRef(false);
  const sliderMin = seekState?.min ?? minTime;
  const sliderMax = seekState?.max ?? duration;
  const seekRange = Math.max(0, sliderMax - sliderMin);
  const displayedTime = seekState?.value ?? currentTime;
  const seekProgress = seekRange
    ? ((Math.min(displayedTime, sliderMax) - sliderMin) / seekRange) * 100
    : 0;

  useEffect(() => {
    const onSeeked = () => setSeekState(null);
    audio.addEventListener("seeked", onSeeked);
    return () => audio.removeEventListener("seeked", onSeeked);
  }, [audio]);

  const finishSeeking = (value) => {
    if (!seekingRef.current) return;
    seekingRef.current = false;
    const target = Math.min(sliderMax, Math.max(sliderMin, Number(value)));
    audio.currentTime = target;
    setSeekState((state) => state && { ...state, value: target });
  };

  const togglePlay = () => {
    if (audio.paused) audio.play().catch(() => {});
    else audio.pause();
  };

  const canSeek = duration > 0;

  return (
    <>
      {/* Compact transport: the toggle sits dead centre, ±10s balance it */}
      <div className="audio-transport">
        <SeekButton step={-10} disabled={!canSeek} onSeek={seekBy} />
        <button
          type="button"
          className="audio-play-btn"
          onClick={togglePlay}
          disabled={!ready}
          aria-label={paused ? "Phát" : "Tạm dừng"}
        >
          {paused ? <Play size={12} fill="currentColor" /> : <Pause size={12} fill="currentColor" />}
        </button>
        <SeekButton step={10} disabled={!canSeek} onSeek={seekBy} />
      </div>

      <div className="audio-progress">
        <span className="audio-time">{formatTime(displayedTime)}</span>
        <div className="audio-seek-wrap">
          <input
            className="audio-range"
            type="range"
            min={sliderMin}
            max={sliderMax || 0}
            step="any"
            value={Math.min(sliderMax || 0, Math.max(sliderMin, displayedTime))}
            style={{
              "--range-progress": `${seekProgress}%`,
            }}
            disabled={!ready || duration <= 0}
            aria-label="Thanh tua"
            onPointerDown={(event) => {
              seekingRef.current = true;
              setSeekState({
                value: Number(event.currentTarget.value),
                min: Number(event.currentTarget.min),
                max: Number(event.currentTarget.max),
              });
            }}
            onChange={(event) => {
              const value = Number(event.currentTarget.value);
              if (seekingRef.current) {
                setSeekState((state) => state && { ...state, value });
                return;
              }
              setSeekState({ value, min: sliderMin, max: sliderMax });
              audio.currentTime = value;
            }}
            onPointerUp={(event) => finishSeeking(event.currentTarget.value)}
            onPointerCancel={(event) => finishSeeking(event.currentTarget.value)}
            onBlur={(event) => finishSeeking(event.currentTarget.value)}
          />
        </div>
        <span className="audio-time">
          {formatTime(duration)}{live ? " · đang tạo" : ""}
        </span>
      </div>
    </>
  );
}

function SeekButton({ step, disabled, onSeek }) {
  const back = step < 0;
  const label = back ? "Lùi 10 giây" : "Tiến 10 giây";
  return (
    <button
      type="button"
      className="audio-seek-btn"
      onClick={() => onSeek(step)}
      disabled={disabled}
      aria-label={label}
      title={label}
    >
      {back ? <RotateCcw size={16} aria-hidden="true" /> : <RotateCw size={16} aria-hidden="true" />}
      <span>10s</span>
    </button>
  );
}
