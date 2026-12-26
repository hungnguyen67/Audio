import "./segmented.css";

/**
 * One row of mutually exclusive tabs — the composer's source picker, the import panel's File/Link.
 * The strip and the tab are sized only by the variables in segmented.css, so both places follow
 * `size` and never drift; anything page-specific (where the strip sits) comes in through className.
 */
export function Segmented({ label, size = "md", value, options, onChange, disabled, className = "" }) {
  return (
    <div
      className={`seg${size === "sm" ? " seg--sm" : ""}${className ? ` ${className}` : ""}`}
      role="tablist"
      aria-label={label}
    >
      {options.map((option) => (
        <button
          key={option.id}
          type="button"
          role="tab"
          id={option.tabId}
          className="seg-item"
          aria-selected={value === option.id}
          aria-controls={option.controls}
          disabled={disabled}
          onClick={() => onChange(option.id)}
        >
          {option.icon}
          {option.label}
        </button>
      ))}
    </div>
  );
}
