import "./slider.css";

/**
 * The app's one slider: a hairline track whose filled run is `--fill`, derived here from the value
 * so no caller has to know the gradient. Value in, number out.
 */
export function Slider({ min = 0, max = 100, step = 1, value, onChange, ...rest }) {
  const fill = max > min ? ((value - min) / (max - min)) * 100 : 0;

  return (
    <input
      type="range"
      className="slider"
      min={min}
      max={max}
      step={step}
      value={value}
      style={{ "--fill": `${fill}%` }}
      onChange={(event) => onChange(Number(event.target.value))}
      {...rest}
    />
  );
}
