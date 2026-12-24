import { useEffect, useId, useRef } from 'react';
import { createPortal } from 'react-dom';
import { ModalFooter, ModalHeader } from '../Modal/ModalChrome';
import "./confirm-dialog.css";

export function ConfirmDialog({
  eyebrow,
  title,
  subject,
  description,
  note,
  confirmLabel = 'Delete',
  cancelLabel = 'Cancel',
  busy = false,
  busyLabel = 'Deleting...',
  confirmClassName = 'confirm-dialog-delete',
  onConfirm,
  onCancel,
}) {
  const titleId = useId();
  const descriptionId = useId();
  const cancelButtonRef = useRef(null);
  const onCancelRef = useRef(onCancel);
  const busyRef = useRef(busy);
  onCancelRef.current = onCancel;
  busyRef.current = busy;

  useEffect(() => {
    cancelButtonRef.current?.focus();
    const handleKeyDown = (event) => {
      if (event.key === 'Escape' && !busyRef.current) onCancelRef.current();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  return createPortal(
    <div
      className="form-modal-backdrop confirm-modal-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !busy) onCancel();
      }}
    >
      <section
        className="form-panel modal--sm modal--shared-chrome confirm-dialog-panel"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={descriptionId}
      >
        <ModalHeader
          eyebrow={eyebrow}
          title={title}
          titleId={titleId}
          onClose={onCancel}
          closeDisabled={busy}
        />
        <div className="confirm-dialog-body">
          {subject && (
            <div className="confirm-dialog-subject">
              <span className="confirm-dialog-subject-art" style={subject.style} aria-hidden="true">
                {subject.photo ? <img src={subject.photo} alt="" /> : null}
              </span>
              <span className="confirm-dialog-subject-text">
                <b>{subject.name}</b>
                {subject.slug ? <code>{subject.slug}</code> : null}
              </span>
              {subject.meta ? <span className="confirm-dialog-subject-meta">{subject.meta}</span> : null}
            </div>
          )}
          <p id={descriptionId} className="confirm-dialog-description">{description}</p>
        </div>
        <ModalFooter
          secondaryLabel={cancelLabel}
          onSecondary={onCancel}
          secondaryDisabled={busy}
          secondaryButtonRef={cancelButtonRef}
          primaryLabel={busy ? busyLabel : confirmLabel}
          onPrimary={onConfirm}
          primaryDisabled={busy}
          primaryClassName={confirmClassName}
          status={note}
        />
      </section>
    </div>,
    document.body,
  );
}
