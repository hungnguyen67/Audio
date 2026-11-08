import { useCallback, useEffect, useRef, useState } from "react";
import { useLocation } from "react-router-dom";
import { Trash2 } from "lucide-react";
import { ttsBlocklistApi } from "../../entities/tts-blocklist/api";
import { ConfirmDialog, ModalFooter, ModalHeader, PageHero, Pagination, toast } from "../../shared/ui";
import "./tts-blocklist.css";
import "../../shared/ui/Button/button.css";
import "../../shared/ui/FormField/form-field.css";
import "../../shared/ui/Modal/modal.css";

const EMPTY_FORM = { word: "" };

export function TTSBlocklistPage() {
  const location = useLocation();
  const cachedEntries = ttsBlocklistApi.getCached();
  const [entries, setEntries] = useState(() => cachedEntries ?? []);
  const [loading, setLoading] = useState(() => cachedEntries === null);
  const [loadError, setLoadError] = useState("");
  const [form, setForm] = useState(EMPTY_FORM);
  const [formOpen, setFormOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [focusWordInputAfterSave, setFocusWordInputAfterSave] = useState(false);
  const wordInputRef = useRef(null);
  const [deletingWord, setDeletingWord] = useState(null);
  const [page, setPage] = useState(1);
  const [revealedWords, setRevealedWords] = useState(() => new Set());
  const pageSize = 5;

  const loadEntries = useCallback(async () => {
    setLoading(ttsBlocklistApi.getCached() === null);
    setLoadError("");
    try {
      setEntries(await ttsBlocklistApi.list());
    } catch (error) {
      setLoadError(error.message);
    } finally {
      setLoading(false);
    }
  }, []);
  const visibleEntries = entries.slice((page - 1) * pageSize, page * pageSize);

  useEffect(() => {
    loadEntries();
  }, [loadEntries, location.pathname]);

  useEffect(() => {
    if (!saving && focusWordInputAfterSave && formOpen) {
      wordInputRef.current?.focus();
      setFocusWordInputAfterSave(false);
    }
  }, [saving, focusWordInputAfterSave, formOpen]);

  const submit = async (event) => {
    event.preventDefault();
    if (saving) return;
    const word = form.word.trim();
    if (!word) {
      toast.error("Chưa nhập từ hoặc cụm từ");
      return;
    }

    setSaving(true);
    try {
      await ttsBlocklistApi.create({ word });
      toast.success(
        "Đã thêm vào danh sách",
        `“${word}” sẽ được xử lý riêng khi tạo audio mới.`,
        3000,
      );
      setForm(EMPTY_FORM);
      setFocusWordInputAfterSave(true);
      void loadEntries();
    } catch (error) {
      toast.error("Không thể lưu mục từ", error.message);
    } finally {
      setSaving(false);
    }
  };

  const openNewEntry = () => {
    setForm(EMPTY_FORM);
    setFormOpen(true);
  };

  const closeForm = () => {
    if (saving) return;
    setForm(EMPTY_FORM);
    setFormOpen(false);
  };

  const toggleWordVisibility = (word) => {
    setRevealedWords((current) => {
      const next = new Set(current);
      if (next.has(word)) next.delete(word);
      else next.add(word);
      return next;
    });
  };

  const allWordsRevealed =
    entries.length > 0 && entries.every((entry) => revealedWords.has(entry.word));

  const toggleAllWordsVisibility = () => {
    setRevealedWords(
      allWordsRevealed ? new Set() : new Set(entries.map((entry) => entry.word)),
    );
  };

  const deleteEntry = async () => {
    if (!deletingWord) return;
    setSaving(true);
    try {
      await ttsBlocklistApi.remove(deletingWord);
      toast.success("Đã xóa khỏi danh sách");
      setRevealedWords((current) => {
        const next = new Set(current);
        next.delete(deletingWord);
        return next;
      });
      await loadEntries();
    } catch (error) {
      toast.error("Không thể xóa mục từ", error.message);
    } finally {
      setSaving(false);
      setDeletingWord(null);
    }
  };

  return (
    <div className="tts-blocklist-page">
      <PageHero
        title="Danh sách từ xử lý khi tạo audio"
        description={`Đang có ${entries.length} mục từ. Quản lý từ/cụm từ được xử lý riêng khi tạo audio.`}
        actions={
          <button type="button" className="btn btn-outline" onClick={openNewEntry}>
            Tạo từ
          </button>
        }
      />

      <section className="section-card">
        <div className="section-head">
          <div>
            <h2 className="section-title">Danh sách từ</h2>
            <p className="section-sub">{entries.length} mục từ</p>
          </div>
          {entries.length > 0 && !loading && !loadError && (
            <button
              type="button"
              className="tts-blocklist-reveal-all"
              onClick={toggleAllWordsVisibility}
              aria-pressed={allWordsRevealed}
            >
              {allWordsRevealed ? "Ẩn tất cả" : "Hiện tất cả"}
            </button>
          )}
        </div>
        {loading ? (
          <div className="empty-state tts-blocklist-empty">Đang tải danh sách...</div>
        ) : loadError ? (
          <div className="empty-state tts-blocklist-empty tts-blocklist-error">
            <p>Không tải được danh sách: {loadError}</p>
            <button type="button" className="btn btn-outline" onClick={loadEntries}>Thử lại</button>
          </div>
        ) : entries.length ? (
          <div
            className="tts-blocklist-table-wrap"
            role="table"
            aria-label="Danh sách từ xử lý khi tạo audio"
          >
            <div className="tts-blocklist-table">
              <div className="tts-blocklist-table-head" role="row">
                <span role="columnheader">Từ hoặc cụm từ</span>
                <span role="columnheader">Thao tác</span>
              </div>
              {visibleEntries.map((entry) => (
                <div className="tts-blocklist-row" role="row" key={entry.word}>
                  <button
                    type="button"
                    className={`tts-blocklist-word${revealedWords.has(entry.word) ? " is-revealed" : ""}`}
                    role="cell"
                    aria-label={`${revealedWords.has(entry.word) ? "Ẩn" : "Hiện"} từ ${entry.word}`}
                    aria-pressed={revealedWords.has(entry.word)}
                    onClick={() => toggleWordVisibility(entry.word)}
                  >
                    {entry.word}
                  </button>
                  <div className="tts-blocklist-actions" role="cell">
                    <button
                      type="button"
                      className="tts-blocklist-delete-button"
                      onClick={() => setDeletingWord(entry.word)}
                      disabled={saving}
                      aria-label={`Xóa ${entry.word}`}
                      title={`Xóa ${entry.word}`}
                    >
                      <Trash2 size={14} aria-hidden="true" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        ) : (
          <div className="empty-state tts-blocklist-empty">
            Danh sách đang trống. Nhấn “Tạo từ” để thêm mục đầu tiên.
          </div>
        )}
        {entries.length > 0 && (
          <Pagination
            total={entries.length}
            page={page}
            pageSize={pageSize}
            onPageChange={setPage}
            summaryOnLeft
          />
        )}
      </section>

      {formOpen && (
        <div
          className="form-modal-backdrop tts-blocklist-modal"
          role="presentation"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) closeForm();
          }}
        >
          <form
            className="form-panel modal--sm tts-blocklist-modal__panel"
            role="dialog"
            aria-modal="true"
            aria-labelledby="tts-blocklist-form-title"
            onSubmit={submit}
          >
            <ModalHeader
              title="Tạo từ xử lý"
              titleId="tts-blocklist-form-title"
              onClose={closeForm}
              closeDisabled={saving}
            />
            <div className="tts-blocklist-form">
              <label className="form-group">
                <span className="form-label">Từ hoặc cụm từ</span>
                <input
                  ref={wordInputRef}
                  className="form-input"
                  maxLength={255}
                  required
                  autoFocus
                  value={form.word}
                  onChange={(event) => setForm((current) => ({ ...current, word: event.target.value }))}
                  disabled={saving}
                  placeholder="Ví dụ: cụm từ cần xử lý"
                />
              </label>
            </div>
            <ModalFooter
              secondaryLabel="Hủy"
              onSecondary={closeForm}
              secondaryDisabled={saving}
              primaryLabel={saving ? "Đang lưu..." : "Tạo từ"}
              primaryType="submit"
              primaryDisabled={saving}
            />
          </form>
        </div>
      )}

      {deletingWord && (
        <ConfirmDialog
          title="Xóa từ khỏi danh sách?"
          description={`"${deletingWord}" sẽ không còn được tách riêng khi tạo audio mới.`}
          busy={saving}
          onConfirm={deleteEntry}
          onCancel={() => {
            if (!saving) setDeletingWord(null);
          }}
        />
      )}
    </div>
  );
}
