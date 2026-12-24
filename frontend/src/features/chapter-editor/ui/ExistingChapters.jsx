import { useEffect, useMemo, useRef, useState } from "react";
import { ConfirmDialog } from "../../../shared/ui";
import { useEditorContext } from "../model/EditorContext";
import { useDeleteChapters } from "../model/useDeleteChapters";

export function ExistingChapters() {
  const {
    state,
    story,
    dispatch: editorDispatch,
    actions,
  } = useEditorContext();
  const dragSelection = useRef(null); // true/false while drag-selecting, null when idle
  const suppressRowClick = useRef(false);
  const modifierKeyDown = useRef(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const { deleting, deleteSelected: deleteChapters } = useDeleteChapters({
    state,
    story,
    editorDispatch,
  });

  const checked = useMemo(() => new Set(state.checkedIds), [state.checkedIds]);
  const chapters = useMemo(
    () => [...(story?.chapters || [])].sort((a, b) => b.number - a.number),
    [story],
  );

  useEffect(() => {
    const stop = () => {
      dragSelection.current = null;
    };
    const trackModifierKey = (event) => {
      if (event.key === "Control" || event.key === "Meta") {
        modifierKeyDown.current = event.type === "keydown";
      }
    };
    const resetModifierKey = () => {
      modifierKeyDown.current = false;
    };
    window.addEventListener("pointerup", stop);
    window.addEventListener("pointercancel", stop);
    window.addEventListener("keydown", trackModifierKey);
    window.addEventListener("keyup", trackModifierKey);
    window.addEventListener("blur", resetModifierKey);
    return () => {
      window.removeEventListener("pointerup", stop);
      window.removeEventListener("pointercancel", stop);
      window.removeEventListener("keydown", trackModifierKey);
      window.removeEventListener("keyup", trackModifierKey);
      window.removeEventListener("blur", resetModifierKey);
    };
  }, []);

  if (!chapters.length) return null;

  const setChecked = (id, value) =>
    editorDispatch({ type: "SET_CHECKED", id, checked: value });

  const deleteSelected = async () => {
    const targets = chapters.filter((chapter) => checked.has(chapter.id));
    if (!targets.length || deleting) return;
    await deleteChapters(targets);
    setConfirmOpen(false);
  };

  return (
    <div
      className="existing-chapters-panel mt-0 flex h-full min-h-0 flex-col border-l border-slate-200 pl-4 max-[860px]:border-l-0 max-[860px]:border-t max-[860px]:px-0 max-[860px]:pt-3"
    >
      <div
        className="mb-2 flex items-center justify-between gap-3 pb-0.5 text-[11px] font-bold uppercase tracking-wide text-slate-600"
      >
        <span>Existing chapters</span>
        <button
          type="button"
          className="existing-chapters-delete h-7 shrink-0 cursor-pointer rounded-md border border-slate-200 bg-white px-2 text-[11px] font-medium text-slate-600 [font-family:inherit] transition-colors hover:not-disabled:border-slate-300 hover:not-disabled:bg-slate-50 hover:not-disabled:text-slate-900 disabled:cursor-not-allowed disabled:bg-white disabled:text-slate-500"
          onClick={() => setConfirmOpen(true)}
          disabled={deleting || !state.checkedIds.length}
        >
          {deleting
            ? "Deleting..."
            : `Delete selected (${state.checkedIds.length})`}
        </button>
      </div>
      <div
        className="chapter-list-scroll min-h-0 flex-1 overflow-y-auto overscroll-contain rounded-tl-[4px] rounded-tr-none rounded-b-none border border-slate-100 pr-1.5 [scrollbar-gutter:stable]"
      >
        {chapters.map((chapter) => (
          <div
            key={chapter.id}
            className="relative grid min-h-[34px] w-full cursor-pointer grid-cols-[14px_24px_minmax(0,1fr)] items-center gap-2 rounded-none border-b border-slate-100 px-2 py-1.5 text-xs text-slate-700 transition-colors last:border-b-0 hover:bg-slate-50"
            onPointerDown={(event) => {
              const isTouch = event.pointerType === "touch";
              if (
                event.target.closest("input") ||
                deleting ||
                (!isTouch && event.button !== 0)
              ) {
                return;
              }
              const isModifiedClick =
                event.ctrlKey || event.metaKey || modifierKeyDown.current;
              if (!isTouch && !isModifiedClick) return;

              suppressRowClick.current = true;
              setChecked(chapter.id, !checked.has(chapter.id));
            }}
            onPointerCancel={() => {
              suppressRowClick.current = false;
            }}
            onClick={(event) => {
              if (suppressRowClick.current) {
                suppressRowClick.current = false;
                event.preventDefault();
                return;
              }
              if (event.target.closest("input") || deleting) return;
              if (event.ctrlKey || event.metaKey || modifierKeyDown.current) {
                return;
              }
              if (event.target.closest("button")) return;
              setChecked(chapter.id, !checked.has(chapter.id));
            }}
            onPointerEnter={(event) => {
              if (dragSelection.current !== null && event.buttons === 1) {
                setChecked(chapter.id, dragSelection.current);
              }
            }}
          >
            <label
              className="absolute inset-y-0 left-0 -right-1.5 z-0 cursor-pointer"
              onPointerDown={(event) => event.stopPropagation()}
              onClick={(event) => event.stopPropagation()}
            >
              <input
                type="checkbox"
                aria-label={`Select chapter ${chapter.number}: ${chapter.title}`}
                checked={checked.has(chapter.id)}
                disabled={deleting}
                className="absolute left-2 top-1/2 size-3 -translate-y-1/2 cursor-pointer rounded border border-slate-300 accent-slate-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-400 disabled:cursor-not-allowed disabled:opacity-55"
                onPointerDown={(event) => {
                  if (event.button !== 0 || deleting) return;
                  dragSelection.current = !checked.has(chapter.id);
                }}
                onChange={(event) => setChecked(chapter.id, event.target.checked)}
              />
            </label>
            <span aria-hidden="true" className="relative z-10" />
            <span
              className="relative z-10 w-6 shrink-0 pointer-events-none tabular-nums text-[11px] text-slate-400"
            >
              {String(chapter.number).padStart(2, "0")}
            </span>
            <button
              type="button"
              className={`relative z-10 min-w-0 w-fit max-w-full justify-self-start cursor-pointer truncate border-0 bg-transparent p-0 text-left text-xs [font-family:inherit] text-slate-600 hover:text-slate-900 ${
                state.editing?.id === chapter.id
                  ? "chapter-title--editing font-bold text-slate-900"
                  : ""
              }`}
              onClick={(event) => {
                event.stopPropagation();
                if (suppressRowClick.current) {
                  suppressRowClick.current = false;
                  event.preventDefault();
                  return;
                }
                if (
                  event.ctrlKey ||
                  event.metaKey ||
                  modifierKeyDown.current
                ) {
                  if (!deleting) {
                    setChecked(chapter.id, !checked.has(chapter.id));
                  }
                  return;
                }
                actions.openChapter(story, chapter);
              }}
            >
              {chapter.title}
            </button>
          </div>
        ))}
      </div>

      {confirmOpen && (
        <ConfirmDialog
          title={`Delete ${state.checkedIds.length} chapters?`}
          description={`The selected chapters of "${story.title}" will be deleted permanently. This cannot be undone.`}
          busy={deleting}
          onConfirm={deleteSelected}
          onCancel={() => {
            if (!deleting) setConfirmOpen(false);
          }}
        />
      )}
    </div>
  );
}
