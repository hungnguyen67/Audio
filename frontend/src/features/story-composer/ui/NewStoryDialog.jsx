import { useEffect } from "react";
import { createPortal } from "react-dom";
import { FileUp, X } from "../../../shared/ui/icons";
import { GENERATE_RATES, VOICE_OPTIONS, usePlayer } from "../../audio-player";
import { Select } from "../../../shared/ui";
import { useComposer } from "../model/useComposer";
import "./composer.css";

const chNo = (number) => String(number).padStart(2, "0");
const thousands = (value) => value.toLocaleString("en-US");

/**
 * New story, built the way the studio prototype builds it: one page of text,
 * what comes from where, and on the right what will actually be read.
 */
export function NewStoryDialog({ onClose }) {
  const { settings, changeVoice } = usePlayer();
  const composer = useComposer({ onClose });
  const {
    title, setTitle, titleRef, imported, pickFile, fileRef,
    rows, characters, minutes, busy, progress, reading, create,
  } = composer;

  useEffect(() => {
    titleRef.current?.focus();
    const onKeyDown = (event) => {
      if (event.key === "Escape" && !busy) onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [busy, onClose, titleRef]);

  return createPortal(
    <div
      className="form-modal-backdrop composer-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !busy) onClose();
      }}
    >
      <section className="composer" role="dialog" aria-modal="true" aria-labelledby="composer-eyebrow">
        <header className="composer-head">
          <div className="grow">
            <p className="eyebrow" id="composer-eyebrow">New story</p>
            <input
              ref={titleRef}
              type="text"
              className="ctitle"
              value={title}
              placeholder="Untitled story"
              aria-label="Story title"
              autoComplete="off"
              onChange={(event) => setTitle(event.target.value)}
            />
          </div>
          <button
            type="button"
            className="form-panel-close"
            aria-label="Close composer"
            onClick={onClose}
            disabled={busy}
          >
            <X size={20} aria-hidden="true" />
          </button>
        </header>

        <div className="composer-body">
          <div className="cwrite">
            <div className="cpanel">
              <button type="button" className="csource" onClick={() => fileRef.current?.click()}>
                <span className="cdrop-mark">
                  <FileUp size={22} strokeWidth={1.6} aria-hidden="true" />
                </span>
                {imported ? (
                  <span>
                    <b>{imported.name}</b>
                    <small>{imported.note}</small>
                    <span className="csource-swap">Choose another file</span>
                  </span>
                ) : (
                  <span>
                    <b>{reading ? "Reading the file…" : "Drop a .txt or .epub here"}</b>
                    <small>Up to 50 MB · parsed on this machine · nothing leaves the device</small>
                    <span className="csource-swap">Or browse for a file</span>
                  </span>
                )}
              </button>
              <input
                ref={fileRef}
                type="file"
                accept=".txt,.epub,text/plain,application/epub+zip"
                className="visually-hidden"
                onChange={(event) => {
                  pickFile(event.target.files?.[0]);
                  event.target.value = "";
                }}
              />
            </div>
          </div>

          <aside className="cside">
            <label className="cfield">
              <span>Voice</span>
              <Select
                value={settings.voice}
                options={VOICE_OPTIONS}
                onChange={changeVoice}
                ariaLabel="Voice"
              />
            </label>

            <label className="cfield">
              <span>Generate at</span>
              <Select
                value={settings.generateRate}
                options={GENERATE_RATES}
                onChange={settings.setGenerateRate}
                ariaLabel="Reading speed of the generated audio"
              />
            </label>

            <div className="cplan">
              <p className="eyebrow">Will be read as</p>
              <div className="cplan-list">
                {rows.length ? (
                  <>
                    {rows.slice(0, 4).map((row) => (
                      <div key={row.number} className="cplan-row">
                        <b>{chNo(row.number)}</b>
                        {thousands(row.characters)} characters
                        <span>~{row.minutes} min</span>
                      </div>
                    ))}
                    {rows.length > 4 && (
                      <div className="cplan-row">
                        <b>+{rows.length - 4}</b>
                        more chapters
                      </div>
                    )}
                  </>
                ) : (
                  <p className="cplan-empty">
                    Nothing to read yet. Add a file and every chapter appears here with its length.
                  </p>
                )}
              </div>
            </div>
          </aside>
        </div>

        <footer className="composer-foot">
          <span className="cstat">
            {busy && progress
              ? progress
              : characters
                ? `${thousands(characters)} characters · ~${minutes} min · ${rows.length} ${
                    rows.length === 1 ? "chapter" : "chapters"
                  }`
                : "0 characters · 0 chapters"}
          </span>
          <div className="cfoot-actions">
            <button type="button" className="btn" onClick={onClose} disabled={busy}>
              Cancel
            </button>
            <button type="button" className="btn btn-primary" onClick={create} disabled={busy}>
              {busy ? "Creating…" : "Create story"}
            </button>
          </div>
        </footer>
      </section>
    </div>,
    document.body,
  );
}
