import { X } from "lucide-react";
import "./modal.css";
import "../Button/button.css";
import "../FormField/form-field.css";

const buttonClassName = "btn modal-action-button";

export function ModalHeader({ title, titleId, onClose, closeDisabled = false, eyebrow, closeRef }) {
  return (
    <header className="form-panel-header">
      <div className="form-panel-heading">
        {eyebrow ? <p className="form-panel-eyebrow">{eyebrow}</p> : null}
        <h2 className="form-panel-title modal-header-title" id={titleId}>
          {title}
        </h2>
      </div>
      <button
        ref={closeRef}
        type="button"
        className="form-panel-close"
        aria-label="Close dialog"
        onClick={onClose}
        disabled={closeDisabled}
      >
        <X size={20} aria-hidden="true" />
      </button>
    </header>
  );
}

export function ModalFooter({
  primaryLabel,
  onPrimary,
  primaryDisabled = false,
  primaryType = "button",
  primaryClassName = "btn-dark",
  secondaryLabel,
  onSecondary,
  secondaryDisabled = false,
  secondaryButtonRef,
  status,
  liveStatus,
}) {
  return (
    <footer className="form-footer">
      <div className="form-footer-row">
        {status && (
          <div className="form-footer-status" aria-live="polite">
            {status}
          </div>
        )}
        <div className="form-footer-buttons">
          <button
            ref={secondaryButtonRef}
            type="button"
            className={`${buttonClassName} btn-outline`}
            onClick={onSecondary}
            disabled={secondaryDisabled}
          >
            {secondaryLabel}
          </button>
          <button
            type={primaryType}
            className={`${buttonClassName} ${primaryClassName}`}
            onClick={primaryType === "button" ? onPrimary : undefined}
            disabled={primaryDisabled}
          >
            {primaryLabel}
          </button>
        </div>
        {liveStatus && (
          <span className="visually-hidden" role="status" aria-live="polite">
            {liveStatus}
          </span>
        )}
      </div>
    </footer>
  );
}
