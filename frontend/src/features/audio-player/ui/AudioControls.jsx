import { useEffect, useMemo, useRef, useState } from "react";
import { ActionButton } from "../../../shared/ui";
import { usePlayer } from "../model/usePlayer";
import "./audio-player.css";

const BARS = 56;

/**
 * Media state the player needs. The chapter is one HTTP file, so its playable window comes from
 * `seekable` and `duration`.
 */
function readClock(audio) {
  const start = audio.seekable.length ? audio.seekable.start(0) : 0;
  const end = Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : 0;
  const buffered = audio.buffered.length ? audio.buffered.end(audio.buffered.length - 1) : 0;
  return {
    time: audio.currentTime || 0,
    start,
    end,
    buffered: Math.min(buffered, end),
    paused: audio.paused,
    ready: audio.readyState >= 2,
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
    // `timeupdate` fires about four times a second; the waveform and the two labels only ever show
    // whole seconds, so a tick that changes nothing visible is dropped instead of re-rendering.
    let shown = "";
    const sync = () => {
      const next = readClock(audio);
      const signature = `${Math.round(next.time)}|${Math.round(next.start)}|${Math.round(next.end)}|${Math.round(next.buffered)}|${next.paused}|${next.ready}`;
      if (signature === shown) return;
      shown = signature;
      setClock(next);
    };
    CLOCK_EVENTS.forEach((name) => audio.addEventListener(name, sync));
    sync();
    return () => CLOCK_EVENTS.forEach((name) => audio.removeEventListener(name, sync));
  }, [audio]);

  return [clock, setClock];
}

export function formatTime(seconds) {
  const total = Math.max(0, Math.round(seconds));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = String(total % 60).padStart(2, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${s}` : `${m}:${s}`;
}

/* The config's generator: a story keeps one silhouette. Heights are relative, so the bars fill
   whatever box the rail gives them instead of being locked to one strip height. */
function barHeights(seed) {
  let state = seed * 9301 + 49297;
  return Array.from({ length: BARS }, () => {
    state = (state * 9301 + 49297) % 233280;
    return 18 + Math.round((state / 233280) * 82);
  });
}

export function AudioControls({ seed, durationSeconds, onStart }) {
  const { audio, seekBy } = usePlayer();
  const [clock] = useAudioClock(audio);
  const bars = useMemo(() => barHeights(seed), [seed]);
  const trackRef = useRef(null);
  const dragging = useRef(false);
  // Before the first press the chapter's own length comes from the story list
  const span = Math.max(0, clock.end - clock.start) || durationSeconds || 0;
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

  // One gesture for mouse and finger, as in the config: press seeks, holding drags
  const onPointerDown = (event) => {
    dragging.current = true;
    event.currentTarget.setPointerCapture(event.pointerId);
    seekToPointer(event);
  };

  const onPointerMove = (event) => {
    if (dragging.current) seekToPointer(event);
  };

  const endDrag = (event) => {
    if (!dragging.current) return;
    dragging.current = false;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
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
          className="wave-bars"
          role="slider"
          tabIndex={0}
          aria-label="Seek audio"
          aria-valuemin={0}
          aria-valuemax={Math.round(span)}
          aria-valuenow={Math.round(position)}
          aria-valuetext={`${formatTime(position)} / ${formatTime(span)}`}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={endDrag}
          onPointerCancel={endDrag}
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
          <span>{formatTime(position)}</span>
          <span>{formatTime(span)}</span>
        </div>
      </div>

      <div className="transport">
        <ActionButton
          mono
          pill
          onClick={() => seekBy(-10)}
          disabled={!span}
          aria-label="Back 10 seconds"
          title="Back 10 seconds"
        >
          −10
        </ActionButton>
        <button
          type="button"
          className="play"
          onClick={togglePlay}
          disabled={!clock.ready && !onStart}
          aria-label={clock.paused ? "Play" : "Pause"}
          aria-pressed={!clock.paused}
        >
          {clock.paused ? (
            /* The config's own glyphs, not the icon library's */
            <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
              <path d="M8 5l11 7-11 7z" />
            </svg>
          ) : (
            <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
              <path d="M8 5h3.2v14H8zM12.8 5H16v14h-3.2z" />
            </svg>
          )}
        </button>
        <ActionButton
          mono
          pill
          onClick={() => seekBy(10)}
          disabled={!span}
          aria-label="Forward 10 seconds"
          title="Forward 10 seconds"
        >
          +10
        </ActionButton>
      </div>
    </>
  );
}

