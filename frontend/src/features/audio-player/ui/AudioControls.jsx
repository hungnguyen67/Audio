import { useEffect, useMemo, useRef, useState } from "react";
import { Pause, Play } from "lucide-react";
import { usePlayer } from "../model/usePlayer";
import { useAudioDuration } from "../model/useAudioDuration";
import "./audio-player.css";

const BARS = 56;

/**
 * Media state the player needs. Progressive (blob:) sources have no real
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
  const total = Math.max(0, Math.round(seconds));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = String(total % 60).padStart(2, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${s}` : `${m}:${s}`;
}

/* Deterministic pseudo-random bars: a chapter keeps its own silhouette */
function barHeights(seed = "") {
  let hash = 0;
  for (let index = 0; index < seed.length; index += 1) {
    hash = (hash * 33 + seed.charCodeAt(index)) % 233280;
  }
  let x = hash || 7;
  return Array.from({ length: BARS }, (_, index) => {
    x = (x * 9301 + 49297) % 233280;
    const wave = Math.sin((index / BARS) * Math.PI * 3.1) * 0.22 + 0.5;
    return Math.max(10, Math.min(100, (x / 233280) * 62 + wave * 52));
  });
}

export function AudioControls({ seed, durationUrl, onStart }) {
  const { audio, seekBy } = usePlayer();
  const [clock] = useAudioClock(audio);
  const bars = useMemo(() => barHeights(seed), [seed]);
  const trackRef = useRef(null);
  // Before the first press the file itself supplies the length shown on the right
  const probed = useAudioDuration(durationUrl);
  const span = Math.max(0, clock.end - clock.start) || probed;
  const position = Math.min(Math.max(clock.time, clock.start), clock.start + span);
  const ratio = span ? (position - clock.start) / span : 0;
  const playedBars = Math.round(ratio * BARS);

  // Nothing is loaded until the first press: the button starts the chapter
  const togglePlay = () => {
    if (!clock.ready) {
      onStart?.();
      return;
    }
    if (audio.paused) audio.play().catch(() => {});
    else audio.pause();
  };

  const seekToPointer = (event) => {
    const box = trackRef.current?.getBoundingClientRect();
    if (!box || !span) return;
    const next = Math.min(1, Math.max(0, (event.clientX - box.left) / box.width));
    audio.currentTime = clock.start + next * span;
  };

  const onPointerDown = (event) => {
    event.currentTarget.setPointerCapture(event.pointerId);
    seekToPointer(event);
  };

  const onPointerMove = (event) => {
    if (event.buttons === 1) seekToPointer(event);
  };

  const onKeyDown = (event) => {
    if (event.key === "ArrowRight") seekBy(5);
    if (event.key === "ArrowLeft") seekBy(-5);
    if (event.key === " " || event.key === "Enter") {
      event.preventDefault();
      togglePlay();
    }
  };

  return (
    <>
      <div className="wave">
        <div
          ref={trackRef}
          className={`wave-bars${clock.ready ? "" : " is-dim"}`}
          role="slider"
          tabIndex={0}
          aria-label="Seek audio"
          aria-valuemin={0}
          aria-valuemax={Math.round(span)}
          aria-valuenow={Math.round(position)}
          aria-valuetext={`${formatTime(position)} / ${formatTime(span)}`}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onKeyDown={onKeyDown}
        >
          {bars.map((height, index) => (
            <i
              key={index}
              className={index < playedBars ? "on" : undefined}
              style={{ height: `${height}%` }}
            />
          ))}
        </div>

        <div className="times">
          <b>{formatTime(position)}</b>
          <span>
            {formatTime(span)}
            {clock.live ? " · generating" : ""}
          </span>
        </div>
      </div>

      <div className="transport">
        <button
          type="button"
          className="tbtn"
          onClick={() => seekBy(-10)}
          disabled={!span}
          aria-label="Back 10 seconds"
          title="Back 10 seconds"
        >
          −10
        </button>
        <button
          type="button"
          className="play"
          onClick={togglePlay}
          disabled={!clock.ready && !onStart}
          aria-label={clock.paused ? "Play" : "Pause"}
          aria-pressed={!clock.paused}
        >
          {clock.paused ? (
            <Play size={19} fill="currentColor" strokeWidth={0} aria-hidden="true" />
          ) : (
            <Pause size={19} fill="currentColor" strokeWidth={0} aria-hidden="true" />
          )}
        </button>
        <button
          type="button"
          className="tbtn"
          onClick={() => seekBy(10)}
          disabled={!span}
          aria-label="Forward 10 seconds"
          title="Forward 10 seconds"
        >
          +10
        </button>
      </div>
    </>
  );
}
