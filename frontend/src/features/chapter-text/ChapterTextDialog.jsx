import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ModalHeader } from "../../shared/ui/Modal/ModalChrome";
import { chaptersApi } from "../../entities/chapter";
import "./chapter-text.css";

const minutes = (characters) => Math.max(1, Math.round(characters / 900));

/** The chapter exactly as the reader sends it to TTS, from the first line down. */
export function ChapterTextDialog({ chapter, onClose }) {
  const titleId = useId();
  const closeRef = useRef(null);
  const [state, setState] = useState({ status: "loading", content: "", error: "" });

  useEffect(() => {
    const controller = new AbortController();
    setState({ status: "loading", content: "", error: "" });
    chaptersApi
      .get(chapter.id, { signal: controller.signal })
      .then((payload) => {
        if (!controller.signal.aborted) {
          setState({ status: "ready", content: payload?.content ?? "", error: "" });
        }
      })
      .catch((error) => {
        if (!controller.signal.aborted) {
          setState({ status: "error", content: "", error: error?.message ?? "Could not read the chapter." });
        }
      });
    return () => controller.abort();
  }, [chapter.id]);

  useEffect(() => {
    closeRef.current?.focus();
    const handleKeyDown = (event) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onClose]);

  const characters = state.content.trim().length;

  return createPortal(
    <div
      className="form-modal-backdrop chapter-text-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <section
        className="form-panel modal--sm modal--shared-chrome chapter-text-panel"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
      >
        <ModalHeader
          eyebrow={`Chapter ${String(chapter.number).padStart(2, "0")}`}
          title={chapter.title}
          titleId={titleId}
          onClose={onClose}
          closeRef={closeRef}
        />

        <div className="chapter-text-body">
          {state.status === "loading" && <p className="chapter-text-note">Reading the chapter…</p>}
          {state.status === "error" && <p className="chapter-text-note is-error">{state.error}</p>}
          {state.status === "ready" &&
            (characters === 0 ? (
              <p className="chapter-text-note">This chapter has no text yet.</p>
            ) : (
              <pre className="chapter-text-content">{state.content}</pre>
            ))}
        </div>

        <footer className="chapter-text-foot">
          <span className="chapter-text-stats">
            {state.status === "ready" && characters > 0
              ? `${characters.toLocaleString("en-US")} characters · ~${minutes(characters)} min of audio`
              : ""}
          </span>
          <button type="button" className="btn btn-outline chapter-text-close" onClick={onClose}>
            Close
          </button>
        </footer>
      </section>
    </div>,
    document.body,
  );
}
