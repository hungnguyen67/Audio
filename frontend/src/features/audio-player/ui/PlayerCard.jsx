import { Select } from "../../../shared/ui";
import { coverStyle } from "../../../shared/lib/storyCover";
import { AudioControls } from "./AudioControls";
import { SPEEDS, VOICES } from "../config";
import { usePlayer } from "../model/usePlayer";
import "./audio-player.css";

/** The player rail beside the chapter list. All state comes from the context. */
export function PlayerCard({ storyId }) {
  const { status, settings, changeVoice, current, chapter } = usePlayer();
  const voiceLabel = VOICES.find((voice) => voice.value === settings.voice)?.label;

  return (
    <div className="player-card">
      <div className="player-eyebrow">
        <span>Now playing</span>
        <span className="player-counter">{chapter ? `CH ${chapter.number}` : "CH —"}</span>
      </div>

      <div
        className="player-cover"
        style={coverStyle(current?.storyId ?? storyId)}
        aria-hidden="true"
      />

      <div className="player-title">{chapter ? chapter.title : "Nothing playing"}</div>
      <div className="player-status">{chapter ? `${voiceLabel ?? "Voice"} · ${settings.speed}×` : status}</div>

      <AudioControls />

      <div className="ctrl-row">
        <div className="ctrl-col">
          <label className="ctrl-label">Voice</label>
          <Select
            className="player-select"
            value={settings.voice}
            options={VOICES}
            onChange={changeVoice}
          />
        </div>
        <div className="ctrl-col">
          <label className="ctrl-label">Speed</label>
          <Select
            className="player-select"
            value={settings.speed}
            options={SPEEDS}
            onChange={(value) => settings.setSpeed(Number(value))}
          />
        </div>
      </div>

      {/* Live status: generation progress, autoplay hand-off, voice changes */}
      {chapter && status && <p className="player-note">{status}</p>}
    </div>
  );
}
