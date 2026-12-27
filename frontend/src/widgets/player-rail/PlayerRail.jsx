import { X } from "../../shared/ui/icons";
import { AudioControls, IDLE_STATUS, VOICES, formatTime } from "../../features/audio-player";
import { usePlayer } from "../../features/audio-player/model/usePlayer";
import { useActiveStory } from "../../features/audio-player/model/useActiveStory";
import { useStories, useStory } from "../../entities/story";
import { ActionButton, Slider } from "../../shared/ui";
import { slugOf } from "../../shared/lib/slug";
import "./rail.css";

/** One strip for both states: the label and the way out of the rail. */
function RailStrip({ onClose }) {
  return (
    <div className="rail-strip">
      <span className="eyebrow">Now playing</span>
      <ActionButton
        size="xs"
        square
        onClick={onClose}
        aria-label="Hide the player"
        title="Hide the player"
      >
        <X size={15} strokeWidth={1.7} aria-hidden="true" />
      </ActionButton>
    </div>
  );
}

const formatSpeed = (speed) => `${Number(speed.toFixed(2))}x`;

export function PlayerRail() {
  const { current, chapter, loaded, status, settings, isPlaying, play, closeRail } = usePlayer();
  const story = useActiveStory();
  const { items: stories } = useStories();
  const playing = useStory(current?.storyId);

  if (!story) {
    return (
      <aside className="rail">
        <RailStrip onClose={closeRail} />

        <div className="rail-empty">
          <span className="rail-empty-mark" aria-hidden="true">
            <svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor" stroke="none">
              <path d="M8 5l11 7-11 7z" />
            </svg>
          </span>
          <p className="rail-empty-title">No story selected</p>
          <p className="rail-empty-hint">
            Play a story from the library and its player lands here.
          </p>
        </div>
      </aside>
    );
  }

  const chapters = story.chapters ?? [];
  const active = playing?.id === story.id ? chapter : null;
  const target = active ?? chapters[0] ?? null;
  const voice = VOICES.find((item) => item.value === settings.voice)?.label ?? "Hoai My";
  const state = !current || !loaded ? "Ready" : isPlaying ? "Playing" : "Paused";
  const count = `${chapters.length} chapter${chapters.length === 1 ? "" : "s"}`;
  // Silence reads as silence: the slider drops to zero and its value spells it out
  const silent = settings.muted || settings.volume === 0;
  const level = settings.muted ? 0 : Math.round(settings.volume * 100);
  const speed = Math.min(3, Math.max(1, settings.speed));

  return (
    <aside className="rail" aria-label="Player">
      <RailStrip onClose={closeRail} />

      {/* Header stays up, settings stay down, the transport takes the slack between */}
      <div className="rail-body">
        <div className="rail-head">
          <p className="rail-chapter">{target ? target.title : "No chapter"}</p>
          <h2 className="rail-title">{story.title}</h2>
          <p className="rail-by">
            {voice} · Vietnamese <i>·</i>{" "}
            {target?.durationSeconds ? formatTime(target.durationSeconds) : "--:--"}
          </p>
          <div className="rail-rule" />
          <p className="rail-state">
            {state} · {count}
          </p>
        </div>

        <div className="clock">
          <AudioControls
            seed={slugOf(story).length + chapters.length}
            durationSeconds={target?.durationSeconds}
            onStart={target ? () => play(story.id, target) : undefined}
          />
        </div>

        {/* No frames and no glyph chips: the caption carries the number, the ends spell the range */}
        <div className="mix">
          <div className="mix-field">
            <span className="mix-cap">
              Speed <b>{formatSpeed(speed)}</b>
            </span>
            <Slider
              min={1}
              max={3}
              step={0.05}
              value={speed}
              onChange={settings.setSpeed}
              aria-label="Playback speed"
              aria-valuetext={formatSpeed(speed)}
            />
            <span className="mix-ends">
              <span>1x</span>
              <span>3x</span>
            </span>
          </div>

          <div className="mix-field">
            <span className="mix-cap">
              <button
                type="button"
                className={`mix-mute${silent ? " is-muted" : ""}`}
                onClick={(event) => {
                  event.preventDefault();
                  settings.toggleMute();
                }}
                aria-pressed={silent}
                aria-label={silent ? "Unmute" : "Mute"}
                title={silent ? "Unmute" : "Mute"}
              >
                Volume
              </button>
              <b>{level}%</b>
            </span>
            <Slider
              min={0}
              max={100}
              value={level}
              onChange={(next) => settings.setVolume(next / 100)}
              aria-label="Volume"
              aria-valuetext={silent ? "Muted" : `${level}%`}
            />
            <span className="mix-ends">
              <span>0</span>
              <span>100</span>
            </span>
          </div>
        </div>
      </div>

      {status && status !== IDLE_STATUS && <p className="rail-status">{status}</p>}
    </aside>
  );
}
