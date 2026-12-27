import { Gauge } from "../../../shared/ui/icons";
import { Slider } from "../../../shared/ui";
import "./speed-control.css";

const MIN_SPEED = 1;
const MAX_SPEED = 3;
/** 0.05 is fine enough to feel continuous and still lands on the round marks (1.5x, 2x, 2.5x). */
const STEP = 0.05;

const formatSpeed = (speed) => `${Number(speed.toFixed(2))}x`;

/**
 * Playback speed as an adjustable range, the way Volume works: a boxed glyph, then the track, with
 * the live value in the caption row. The gauge snaps back to normal speed — the same one-tap escape
 * Volume's speaker offers.
 */
export function SpeedControl({ value, onChange }) {
  const speed = Math.min(MAX_SPEED, Math.max(MIN_SPEED, value));

  return (
    <div className="speed">
      <div className="speed-head">
        <span className="speed-caption">Speed</span>
        <span className="speed-value">{formatSpeed(speed)}</span>
      </div>

      <div className="speed-row">
        <button
          type="button"
          className="speed-gauge"
          onClick={() => onChange(MIN_SPEED)}
          aria-label="Normal speed"
          title="Normal speed (1x)"
        >
          <Gauge size={15} strokeWidth={1.6} aria-hidden="true" />
        </button>

        <Slider
          min={MIN_SPEED}
          max={MAX_SPEED}
          step={STEP}
          value={speed}
          onChange={onChange}
          aria-label="Playback speed"
          aria-valuetext={formatSpeed(speed)}
        />
      </div>
    </div>
  );
}
