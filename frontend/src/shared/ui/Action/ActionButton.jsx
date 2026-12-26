import "./action.css";

/**
 * A small action inside a row, a toolbar or a transport.
 *
 * The box is described by class names rather than by inline numbers: `size` (md | sm | xs),
 * `outline`, `mono`, `pill`, `square` and `on` each map to a modifier in `action.css`, so the
 * height, padding, radius and type of every one of these buttons are edited in that one file.
 */
export function ActionButton({
  size = "md",
  outline = false,
  mono = false,
  pill = false,
  square = false,
  on = false,
  className = "",
  children,
  ...rest
}) {
  const classes = ["action"];
  if (size !== "md") classes.push(`action--${size}`);
  if (outline) classes.push("action--outline");
  if (mono) classes.push("action--mono");
  if (pill) classes.push("action--pill");
  if (square) classes.push("action--square");
  if (on) classes.push("action--on");
  if (className) classes.push(className);

  return (
    <button type="button" className={classes.join(" ")} {...rest}>
      {children}
    </button>
  );
}
