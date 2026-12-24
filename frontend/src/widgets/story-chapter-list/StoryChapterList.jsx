import { useEffect, useRef } from "react";
import { Check } from "lucide-react";
import { Pagination } from "../../shared/ui";
import "../../shared/ui/DataTable/data-table.css";

export function StoryChapterList({
  chapters,
  totalChapters,
  selectedChapterId,
  lastListenedChapter,
  page,
  pageSize,
  onPageChange,
  onSelectChapter,
  selectedChapterIds,
  selectedReadyChapterCount,
  readyChapterCount,
  onToggleChapterSelection,
  onSelectAllReady,
  onClearSelection,
}) {
  const allReadySelected =
    readyChapterCount > 0 && selectedReadyChapterCount === readyChapterCount;
  const dragSelection = useRef(null);
  const suppressRowClick = useRef(false);

  useEffect(() => {
    const stopSelection = () => {
      dragSelection.current = null;
    };
    window.addEventListener("pointerup", stopSelection);
    window.addEventListener("pointercancel", stopSelection);
    return () => {
      window.removeEventListener("pointerup", stopSelection);
      window.removeEventListener("pointercancel", stopSelection);
    };
  }, []);

  return (
    <div className="section-card">
      <div className="section-head">
        <div>
          <div className="section-title">Chapter list</div>
          <div className="section-sub">{totalChapters} {totalChapters === 1 ? "chapter" : "chapters"}</div>
        </div>
        <div className="chapter-selection-actions">
          <span className="chapter-selection-count">
            {selectedReadyChapterCount}/{readyChapterCount} audio selected
          </span>
          <button
            type="button"
            className="chapter-selection-toggle"
            aria-pressed={allReadySelected}
            onClick={allReadySelected ? onClearSelection : onSelectAllReady}
            disabled={!readyChapterCount}
          >
            <span
              className={`chapter-selection-indicator${allReadySelected ? " is-checked" : ""}`}
              aria-hidden="true"
            >
              {allReadySelected && <Check size={11} />}
            </span>
            {allReadySelected ? "Clear selection" : "Select all"}
          </button>
        </div>
      </div>

      <div className="ch-tbl">
        {chapters.map((chapter) => (
          <div
            key={chapter.id}
            className={`dt-row${selectedChapterId === chapter.id ? " active" : ""}${lastListenedChapter === chapter.number ? " progress" : ""}`}
            onPointerDown={(event) => {
              const isCheckbox = event.target.closest(
                ".chapter-selection-checkbox",
              );
              const isTouch = event.pointerType === "touch";
              const isModifiedClick = event.ctrlKey || event.metaKey;
              if (event.button !== 0 || isCheckbox) return;

              if (isTouch || isModifiedClick) {
                suppressRowClick.current = true;
                const nextChecked = !selectedChapterIds.has(chapter.id);
                dragSelection.current = isModifiedClick ? nextChecked : null;
                if (chapter.audioUrl) {
                  onToggleChapterSelection(chapter.id, nextChecked);
                }
              }
            }}
            onPointerEnter={(event) => {
              if (dragSelection.current !== null && event.buttons === 1) {
                if (chapter.audioUrl) {
                  onToggleChapterSelection(chapter.id, dragSelection.current);
                }
              }
            }}
            onClick={(event) => {
              if (suppressRowClick.current) {
                suppressRowClick.current = false;
                event.preventDefault();
                return;
              }
              if (event.target.closest(".chapter-selection-checkbox")) return;
              if (event.ctrlKey || event.metaKey) return;
              onSelectChapter(chapter);
            }}
            onPointerCancel={() => {
              suppressRowClick.current = false;
            }}
          >
            <input
              type="checkbox"
              className="chapter-selection-checkbox"
              aria-label={`Select chapter ${chapter.number} to merge`}
              title={
                chapter.audioUrl
                  ? `Select chapter ${chapter.number} to merge`
                  : "Only chapters with generated audio can be selected"
              }
              checked={selectedChapterIds.has(chapter.id)}
              disabled={!chapter.audioUrl}
              onClick={(event) => event.stopPropagation()}
              onChange={(event) =>
                onToggleChapterSelection(chapter.id, event.target.checked)
              }
            />
            <span className="row-num">
              {String(chapter.number).padStart(2, "0")}
            </span>
            <button
              type="button"
              className="chapter-play-button"
            >
              <span className="ch-title">{chapter.title}</span>
            </button>
          </div>
        ))}
      </div>
      <Pagination
        total={totalChapters}
        page={page}
        pageSize={pageSize}
        onPageChange={onPageChange}
        summaryOnLeft
      />
    </div>
  );
}
