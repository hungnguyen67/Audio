import { Select } from "../../../shared/ui";
import { AudioControls, AudioVolume, SeekButtons } from "./AudioControls";
import { SPEEDS, VOICES } from "../config";
import { usePlayer } from "../model/usePlayer";
import "./audio-player.css";

/** Bản đầy đủ, hiển thị trong trang truyện. Mọi state lấy từ context. */
export function PlayerCard() {
  const { status, settings, changeVoice } = usePlayer();

  return (
    <div className="player-card">
      <div className="player-label">Đang phát</div>

      <div className="player-status">{status}</div>
      <AudioControls />

      <div className="ctrl-row">
        <div className="ctrl-col">
          <label className="ctrl-label">Giọng đọc</label>
          <Select
            className="player-select"
            value={settings.voice}
            options={VOICES}
            onChange={changeVoice}
          />
        </div>
        <div className="ctrl-col">
          <label className="ctrl-label">Tốc độ</label>
          <Select
            className="player-select"
            value={settings.speed}
            options={SPEEDS}
            onChange={(value) => settings.setSpeed(Number(value))}
          />
        </div>
      </div>

      <div className="audio-actions-row">
        <AudioVolume />
        <SeekButtons />
      </div>
    </div>
  );
}
