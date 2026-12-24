import { useEffect } from "react";
import { createPortal } from "react-dom";
import { FileUp, X } from "lucide-react";
import { GENERATE_RATES, VOICES, usePlayer } from "../../audio-player";
import { Select } from "../../../shared/ui";
import { useComposer } from "../model/useComposer";
import "./composer.css";

const VOICE_OPTIONS = VOICES.map(({ value, label }) => ({ value, label }));
const GENERATE_OPTIONS = GENERATE_RATES.map(({ value, label }) => ({ value, label }));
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
    tabs, tab, setTab, title, setTitle, titleRef, text, setText, imported,
    link, setLink, pickFile, fetchLink, fileRef, rows, characters, minutes,
    busy, reading, create,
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
            <div className="ctabs" role="tablist" aria-label="Where the text comes from">
              {tabs.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  role="tab"
                  className="ctab"
                  aria-selected={tab === item.id}
                  onClick={() => setTab(item.id)}
                >
                  {item.label}
                </button>
              ))}
            </div>

            {tab === "paste" && (
              <div className="cpanel" role="tabpanel">
                <textarea
                  className="ctext"
                  value={text}
                  onChange={(event) => setText(event.target.value)}
                  placeholder="Paste the story here. Chapters split on blank lines — or let us find the breaks."
                  aria-label="Story text"
                />
              </div>
            )}

            {tab === "file" && (
              <div className="cpanel" role="tabpanel">
                <button type="button" className="cdrop" onClick={() => fileRef.current?.click()}>
                  <span className="cdrop-mark">
                    <FileUp size={18} strokeWidth={1.7} aria-hidden="true" />
                  </span>
                  <span>
                    <b>{reading ? "Reading the file…" : "Choose a text file"}</b>
                    <small>.txt or .epub · up to 20 MB · nothing leaves this device</small>
                  </span>
                </button>
                {imported?.note && (
                  <p className="cnote">
                    <b>Read</b> · {imported.note}
                  </p>
                )}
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
            )}

            {tab === "link" && (
              <div className="cpanel" role="tabpanel">
                <div className="clink">
                  <input
                    type="url"
                    className="cinput"
                    value={link}
                    onChange={(event) => setLink(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === "Enter") fetchLink();
                    }}
                    placeholder="https://truyen.vn/…/chuong-1"
                    aria-label="Story URL"
                  />
                  <button type="button" className="btn" onClick={fetchLink} disabled={reading}>
                    {reading ? "Fetching…" : "Fetch"}
                  </button>
                </div>
                {imported?.note && (
                  <p className="cnote">
                    <b>Fetched</b> · {imported.note}
                  </p>
                )}
              </div>
            )}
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
                options={GENERATE_OPTIONS}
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
                    Nothing to read yet. Paste a text and the chapters appear here.
                  </p>
                )}
              </div>
            </div>
          </aside>
        </div>

        <footer className="composer-foot">
          <span className="cstat">
            {characters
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
