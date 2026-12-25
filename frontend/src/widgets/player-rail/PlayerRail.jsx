import { useSelector } from "react-redux";
import { Volume1, Volume2, VolumeX, X } from "lucide-react";
import { AudioControls, IDLE_STATUS, SPEEDS, VOICES } from "../../features/audio-player";
import { usePlayer } from "../../features/audio-player/model/usePlayer";
import { useActiveStory } from "../../features/audio-player/model/useActiveStory";
import { selectStories, selectStoryById } from "../../entities/story";
import { Select } from "../../shared/ui";
import { coverStyle } from "../../shared/lib/storyCover";
import { useStoryPhotos } from "../../shared/lib/storyPhoto";
import { slugOf } from "../../shared/lib/slug";
import "./rail.css";

const VOICE_OPTIONS = VOICES.map(({ value, label }) => ({ value, label }));
const SPEED_OPTIONS = SPEEDS.map(({ value, label }) => ({ value, label }));

/** One strip for both states: the label and the way out of the rail. */
function RailStrip({ onClose }) {
  return (
    <div className="rail-strip">
      <span className="eyebrow">Now playing</span>
      <button
        type="button"
        className="rail-close"
        onClick={onClose}
        aria-label="Hide the player"
        title="Hide the player"
      >
        <X size={15} strokeWidth={1.7} aria-hidden="true" />
      </button>
    </div>
  );
}

export function PlayerRail() {
  const { current, chapter, loaded, status, settings, isPlaying, play, changeVoice, closeRail } =
    usePlayer();
  const story = useActiveStory();
  const stories = useSelector(selectStories);
  const playing = useSelector(selectStoryById(current?.storyId));
  const photos = useStoryPhotos();
  // Silence reads as silence: the slider drops to zero and its fill empties with it.
  const silent = settings.muted || settings.volume === 0;
  const level = settings.muted ? 0 : Math.round(settings.volume * 100);
  const SpeakerGlyph = silent ? VolumeX : level < 50 ? Volume1 : Volume2;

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
  const rank = stories.findIndex((item) => item.id === story.id);
  const active = playing?.id === story.id ? chapter : null;
  const target = active ?? chapters[0] ?? null;
  const voice = VOICES.find((item) => item.value === settings.voice)?.label ?? "Hoai My";
  const state = !current || !loaded ? "Ready" : isPlaying ? "Playing" : "Paused";

  return (
    <aside className="rail" aria-label="Player">
      <RailStrip onClose={closeRail} />

      <div className="rail-core">
        <div className="art" style={coverStyle(rank)} aria-hidden="true">
          {photos[story.id] ? <img className="art-photo" src={photos[story.id]} alt="" /> : null}
        </div>

        <div className="rail-meta">
          <div className="now">
            <h2 className="now-title">{story.title}</h2>
            <p className="now-by">
              {voice} · Vietnamese · {target ? target.title : "no chapter yet"}
            </p>
          </div>

          <div className="now-tags">
            <span className={`tag${target?.audioUrl ? " is-hi" : ""}`}>{state}</span>
            <span className="tag">
              {chapters.length} chapter{chapters.length === 1 ? "" : "s"}
            </span>
          </div>
        </div>
      </div>

      <AudioControls
        seed={slugOf(story).length + chapters.length}
        durationSeconds={target?.durationSeconds}
        onStart={target ? () => play(story.id, target) : undefined}
      />

      {status && status !== IDLE_STATUS && <p className="rail-status">{status}</p>}

      <div className="fields">
        <label className="field">
          <span>Voice</span>
          <Select value={settings.voice} options={VOICE_OPTIONS} onChange={changeVoice} ariaLabel="Voice" />
        </label>

        <label className="field">
          <span>Speed</span>
          <Select
            value={settings.speed}
            options={SPEED_OPTIONS}
            onChange={settings.setSpeed}
            ariaLabel="Speed"
          />
        </label>
      </div>

      <div className="field field-volume">
        <span>Volume</span>
        <div className="volume">
          <button
            type="button"
            className={`vol-mute${silent ? " is-muted" : ""}`}
            onClick={settings.toggleMute}
            aria-label={silent ? "Unmute" : "Mute"}
            aria-pressed={silent}
            title={silent ? "Unmute" : "Mute"}
          >
            <SpeakerGlyph size={17} strokeWidth={1.7} aria-hidden="true" />
          </button>

          <input
            type="range"
            className="vol-range"
            min="0"
            max="100"
            step="1"
            value={level}
            style={{ "--vol": `${level}%` }}
            onChange={(event) => settings.setVolume(Number(event.target.value) / 100)}
            aria-label="Volume"
            aria-valuetext={silent ? "Muted" : `${level}%`}
          />
        </div>
      </div>
    </aside>
  );
}
