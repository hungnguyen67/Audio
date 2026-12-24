import { X } from "lucide-react";
import "./modal.css";
import "../Button/button.css";
import "../FormField/form-field.css";

const buttonClassName = "btn modal-action-button";

export function ModalHeader({ title, titleId, onClose, closeDisabled = false }) {
  return (
    <header className="form-panel-header">
      <h2 className="form-panel-title modal-header-title" id={titleId}>
        {title}
      </h2>
      <button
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
  statusOnLeft = false,
  primaryFirst = false,
  status,
  liveStatus,
}) {
  return (
    <footer className="form-footer">
      <div
        className="flex w-full min-w-0 items-center gap-3"
      >
        {status && (
          <div
            className={`min-w-0 flex-1 text-slate-500 ${statusOnLeft ? "order-2 text-left text-[11px] leading-4" : "text-right text-xs"}`}
            aria-live="polite"
          >
            {status}
          </div>
        )}
        <div
          className={`form-footer-buttons${statusOnLeft ? " is-status-on-left" : ""}${primaryFirst ? " is-primary-first" : ""}`}
        >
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
