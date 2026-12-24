import { useEffect, useState } from "react";
import { Pause, Play, RotateCcw, RotateCw } from "lucide-react";
import { usePlayer } from "../model/usePlayer";
import "./audio-player.css";

/**
 * Media state the player bar needs. Progressive (blob:) sources have no real
 * duration, so their playable window comes from `buffered` instead.
 */
function readClock(audio) {
  const progressive = audio.src.startsWith("blob:");
  const ranges = progressive ? audio.buffered : audio.seekable;
  const start = ranges.length ? ranges.start(0) : 0;
  const rawEnd = progressive
    ? ranges.length
      ? ranges.end(ranges.length - 1)
      : 0
    : audio.duration;
  const end = Number.isFinite(rawEnd) && rawEnd > 0 ? rawEnd : 0;
  const buffered = audio.buffered.length ? audio.buffered.end(audio.buffered.length - 1) : 0;
  return {
    time: audio.currentTime || 0,
    start,
    end,
    buffered: Math.min(buffered, end),
    paused: audio.paused,
    ready: audio.readyState >= 2,
    live: progressive && audio.duration === Infinity && end > start,
  };
}

const CLOCK_EVENTS = [
  "timeupdate",
  "durationchange",
  "loadedmetadata",
  "progress",
  "play",
  "pause",
  "emptied",
  "seeked",
];

function useAudioClock(audio) {
  const [clock, setClock] = useState(() => readClock(audio));
  useEffect(() => {
    const sync = () => setClock(readClock(audio));
    CLOCK_EVENTS.forEach((name) => audio.addEventListener(name, sync));
    sync();
    return () => CLOCK_EVENTS.forEach((name) => audio.removeEventListener(name, sync));
  }, [audio]);
  return [clock, setClock];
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
  const [clock, setClock] = useAudioClock(audio);
  const span = Math.max(0, clock.end - clock.start);
  const position = Math.min(Math.max(clock.time, clock.start), clock.start + span);
  const percent = (value) => (span ? ((Math.min(Math.max(value, clock.start), clock.start + span) - clock.start) / span) * 100 : 0);

  const togglePlay = () => {
    if (audio.paused) audio.play().catch(() => {});
    else audio.pause();
  };

  const scrub = (event) => {
    const value = Number(event.currentTarget.value);
    audio.currentTime = value;
    // Paint the new position immediately; timeupdate follows on the next frame.
    setClock((current) => ({ ...current, time: value }));
  };

  return (
    <>
      {/* Seek line first, clock under it, transport centred beneath both */}
      <div
        className="audio-progress"
        style={{
          "--range-played": `${percent(position)}%`,
          "--range-buffered": `${percent(Math.max(clock.buffered, position))}%`,
        }}
      >
        <input
          className="audio-range"
          type="range"
          min={clock.start}
          max={clock.start + span}
          step="0.1"
          value={position}
          onChange={scrub}
          disabled={!clock.ready || span <= 0}
          aria-label="Seek bar"
          aria-valuetext={`${formatTime(position)} / ${formatTime(span)}`}
        />
        <div className="audio-clock">
          <span className="audio-time is-current">{formatTime(position)}</span>
          <span className="audio-time">
            {formatTime(span)}
            {clock.live ? " · generating" : ""}
          </span>
        </div>
      </div>

      <div className="audio-transport">
        <SeekButton step={-10} disabled={!span} onSeek={seekBy} />
        <button
          type="button"
          className="audio-play-btn"
          onClick={togglePlay}
          disabled={!clock.ready}
          aria-label={clock.paused ? "Play" : "Pause"}
        >
          {clock.paused ? (
            <Play size={15} fill="currentColor" strokeWidth={0} />
          ) : (
            <Pause size={15} fill="currentColor" strokeWidth={0} />
          )}
        </button>
        <SeekButton step={10} disabled={!span} onSeek={seekBy} />
      </div>
    </>
  );
}

function SeekButton({ step, disabled, onSeek }) {
  const back = step < 0;
  const label = back ? "Back 10 seconds" : "Forward 10 seconds";
  return (
    <button
      type="button"
      className="audio-seek-btn"
      onClick={() => onSeek(step)}
      disabled={disabled}
      aria-label={label}
      title={label}
    >
      {back ? <RotateCcw size={14} aria-hidden="true" /> : <RotateCw size={14} aria-hidden="true" />}
      <span>10s</span>
    </button>
  );
}
