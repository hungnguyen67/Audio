import { useEffect, useMemo, useState } from "react";
import { useSelector } from "react-redux";
import { Link, useParams } from "react-router-dom";
import { Volume2, VolumeX } from "lucide-react";
import { selectStories, selectStoriesStatus, selectStoryById } from "../../entities/story";
import { Select } from "../../shared/ui";
import { coverStyle } from "../../shared/lib/storyCover";
import { SPEEDS, VOICES, AudioControls, usePlayer } from "../../features/audio-player";
import "./player-stage.css";

/** The stage: one cover, one seek waveform, one transport, two selects. */
export function PlayerPage() {
  const { storyId } = useParams();
  const stories = useSelector(selectStories);
  const status = useSelector(selectStoriesStatus);
  const routed = useSelector(selectStoryById(storyId));
  const player = usePlayer();
  const { current, chapter, audio, settings, changeVoice, play, status: playerStatus } = player;
  const { volume, setVolume } = settings;
  const [muted, setMuted] = useState(false);

  // Routed story first, then whatever is loaded, then the library's first row
  const story = routed ?? stories.find((item) => item.id === current?.storyId) ?? stories[0];
  const chapters = story?.chapters ?? [];
  const liveChapter = current?.storyId === story?.id ? chapter : null;
  const shownChapter = liveChapter ?? chapters.find((item) => item.audioUrl) ?? chapters[0] ?? null;
  const index = shownChapter ? chapters.findIndex((item) => item.id === shownChapter.id) : -1;
  const total = chapters.length;

  useEffect(() => {
    audio.volume = muted ? 0 : volume;
  }, [audio, volume, muted]);

  const cover = useMemo(() => coverStyle(story?.id), [story?.id]);

  if (!story) {
    const loading = status === "idle" || status === "loading";
    return (
      <div className="player-empty" role="status">
        <p>{loading ? "Loading the library…" : "No stories yet. Create one from Manage stories."}</p>
        {!loading && (
          <Link className="btn btn-dark" to="/admin">
            New story
          </Link>
        )}
      </div>
    );
  }

  const step = (delta) => {
    const next = chapters[index + delta];
    if (next) play(story.id, next);
  };

  const voiceLabel = VOICES.find((voice) => voice.value === settings.voice)?.label ?? "Voice";

  return (
    <div className="player-stage" style={cover}>
      <div className="np">
        <div className="cover" role="img" aria-label={`Cover of ${story.title}`} />

        <div className="np-meta">
          <div className="eyebrow">
            {liveChapter ? "Now playing" : "Ready"} · Chapter {shownChapter?.number ?? 0}/{total}
          </div>
          <h1 className="np-title">{shownChapter?.title || story.title}</h1>
          <div className="np-by">{story.title}</div>
          <div className="np-tags">
            <span className="tag is-accent">{settings.speed}×</span>
            <span className="tag">{voiceLabel}</span>
            <span className="tag">
              {total} {total === 1 ? "chapter" : "chapters"}
            </span>
          </div>
        </div>
      </div>

      <AudioControls
        seed={shownChapter?.id ?? story.id}
        canPrev={index > 0}
        canNext={index >= 0 && index < total - 1}
        onPrev={() => step(-1)}
        onNext={() => step(1)}
        onStart={shownChapter ? () => play(story.id, shownChapter) : undefined}
      />

      <div className="subrow">
        <div className="field">
          <span className="field-label">Speed</span>
          <Select
            className="player-select"
            value={settings.speed}
            options={SPEEDS}
            onChange={(value) => settings.setSpeed(Number(value))}
          />
        </div>
        <div className="field">
          <span className="field-label">Voice</span>
          <Select
            className="player-select"
            value={settings.voice}
            options={VOICES}
            onChange={changeVoice}
          />
        </div>

        <div className="vol">
          <button
            type="button"
            className="icon-btn"
            onClick={() => setMuted((value) => !value)}
            aria-label={muted ? "Unmute" : "Mute"}
            aria-pressed={muted}
            title={muted ? "Unmute" : "Mute"}
          >
            {muted ? <VolumeX size={16} strokeWidth={1.8} /> : <Volume2 size={16} strokeWidth={1.8} />}
          </button>
          <input
            type="range"
            className="vol-range"
            min={0}
            max={100}
            value={muted ? 0 : Math.round(volume * 100)}
            aria-label="Volume"
            onChange={(event) => {
              setVolume(Number(event.target.value) / 100);
              setMuted(false);
            }}
          />
        </div>
      </div>

      {liveChapter && playerStatus && <p className="player-note">{playerStatus}</p>}

      <p className="hintline">
        <kbd>Space</kbd> play/pause · <kbd>Q</kbd> chapters · <kbd>/</kbd> search · click the
        waveform to seek
      </p>
    </div>
  );
}
