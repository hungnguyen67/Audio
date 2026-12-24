import { Link } from "react-router-dom";
import { useSelector } from "react-redux";
import { AudioControls, IDLE_STATUS, SPEEDS, VOICES } from "../../features/audio-player";
import { usePlayer } from "../../features/audio-player/model/usePlayer";
import { useActiveStory } from "../../features/audio-player/model/useActiveStory";
import { selectStories, selectStoryById } from "../../entities/story";
import { coverStyle } from "../../shared/lib/storyCover";
import { slugOf } from "../../shared/lib/slug";
import "./rail.css";

export function PlayerRail() {
  const { current, chapter, status, settings, isPlaying, play, changeVoice } = usePlayer();
  const story = useActiveStory();
  const stories = useSelector(selectStories);
  const playing = useSelector(selectStoryById(current?.storyId));

  if (!story) {
    return (
      <aside className="rail">
        <div className="rail-empty">
          <p>Nothing to play yet.</p>
          <Link to="/admin" className="btn btn-outline btn-sm">
            Create a story
          </Link>
        </div>
      </aside>
    );
  }

  const chapters = story.chapters ?? [];
  const rank = stories.findIndex((item) => item.id === story.id);
  const active = playing?.id === story.id ? chapter : null;
  const target = active ?? chapters[0] ?? null;
  const index = target ? chapters.findIndex((item) => item.id === target.id) : -1;
  // The config queues the other stories, not the rest of this one
  const upNext = stories.filter((item) => item.id !== story.id).slice(0, 3);
  const voice = VOICES.find((item) => item.value === settings.voice)?.label ?? "Hoai My";
  const state = !current ? "Ready" : isPlaying ? "Playing" : "Paused";
  const start = (other) => {
    const first = (other.chapters ?? []).find((item) => item.audioCount || item.audioUrl);
    if (first) play(other.id, first);
  };

  return (
    <aside className="rail" aria-label="Player">
      <div className="rail-strip">
        <span className="eyebrow">Now playing</span>
        <span className="rail-ch">
          {index >= 0 ? `CH ${index + 1} / ${chapters.length}` : `${chapters.length} chapter${chapters.length === 1 ? "" : "s"}`}
        </span>
      </div>

      <div className="rail-core">
        <div className="art" style={coverStyle(rank)} aria-hidden="true" />

        <div className="rail-meta">
          <div className="now">
            <h2 className="now-title">{story.title}</h2>
            <p className="now-by">
              {voice} · Vietnamese · {target ? target.title : "no chapter yet"}
            </p>
          </div>

          <div className="now-tags">
            <span className={`tag${target?.audioCount || target?.audioUrl ? " is-hi" : ""}`}>{state}</span>
            <span className="tag">
              {chapters.length} chapter{chapters.length === 1 ? "" : "s"}
            </span>
          </div>
        </div>
      </div>

      <AudioControls
        seed={slugOf(story).length + chapters.length}
        durationUrl={target?.audioUrl}
        onStart={target ? () => play(story.id, target) : undefined}
      />

      {status && status !== IDLE_STATUS && <p className="rail-status">{status}</p>}

      <div className="fields">
        <label className="field">
          <span>Voice</span>
          <select value={settings.voice} onChange={(event) => changeVoice(event.target.value)}>
            {VOICES.map((voice) => (
              <option key={voice.value} value={voice.value}>
                {voice.label}
              </option>
            ))}
          </select>
        </label>

        <label className="field">
          <span>Speed</span>
          <select
            value={settings.speed}
            onChange={(event) => settings.setSpeed(Number(event.target.value))}
          >
            {SPEEDS.map((speed) => (
              <option key={speed.value} value={speed.value}>
                {speed.label}
              </option>
            ))}
          </select>
        </label>
      </div>

      {upNext.length > 0 && (
        <div className="upnext">
          <p className="upnext-head">
            Up next
            <span>{upNext.length}</span>
          </p>
          {upNext.map((item) => {
            const count = item.chapters?.length ?? 0;
            return (
              <button key={item.id} type="button" className="next-row" onClick={() => start(item)}>
                <span
                  className="next-cover"
                  style={coverStyle(stories.findIndex((one) => one.id === item.id))}
                  aria-hidden="true"
                />
                <span className="next-text">
                  <span className="next-title">{item.title}</span>
                  <span className="next-meta">
                    {count} chapter{count === 1 ? "" : "s"}
                  </span>
                </span>
              </button>
            );
          })}
        </div>
      )}
    </aside>
  );
}
