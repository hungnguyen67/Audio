import { Select } from "../../../shared/ui";
import { AudioControls } from "./AudioControls";
import { SPEEDS, VOICES } from "../config";
import { usePlayer } from "../model/usePlayer";
import "./audio-player.css";

/** Full card shown on the story page. All state comes from the context. */
export function PlayerCard() {
  const { status, settings, changeVoice } = usePlayer();

  return (
    <div className="player-card">
      <div className="player-label">Now playing</div>

      <div className="player-status">{status}</div>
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
    </div>
  );
}
