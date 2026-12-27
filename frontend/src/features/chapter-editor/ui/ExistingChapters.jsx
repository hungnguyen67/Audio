import { useEffect, useMemo, useRef, useState } from "react";
import { Trash2 } from "../../../shared/ui/icons";
import { ConfirmDialog } from "../../../shared/ui";
import { slugOf } from "../../../shared/lib/slug";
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
    <div className="existing-chapters-panel">
      <div className="existing-chapters-head">
        <span className="existing-chapters-title">
          Existing chapters
          <span className="existing-chapters-count">{chapters.length}</span>
        </span>
        <button
          type="button"
          className="existing-chapters-delete"
          onClick={() => setConfirmOpen(true)}
          disabled={deleting || !state.checkedIds.length}
          title="Delete the selected chapters"
        >
          <Trash2 size={13} strokeWidth={1.8} aria-hidden="true" />
          {deleting
            ? "Deleting…"
            : `Delete${state.checkedIds.length ? ` (${state.checkedIds.length})` : ""}`}
        </button>
      </div>
      <div className="chapter-list-scroll">
        {chapters.map((chapter) => (
          <div
            key={chapter.id}
            className="chapter-row"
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
              className="chapter-row__pick"
              onPointerDown={(event) => event.stopPropagation()}
              onClick={(event) => event.stopPropagation()}
            >
              <input
                type="checkbox"
                aria-label={`Select chapter ${chapter.number}: ${chapter.title}`}
                checked={checked.has(chapter.id)}
                disabled={deleting}
                className="chapter-row__check"
                onPointerDown={(event) => {
                  if (event.button !== 0 || deleting) return;
                  dragSelection.current = !checked.has(chapter.id);
                }}
                onChange={(event) => setChecked(chapter.id, event.target.checked)}
              />
            </label>
            <span className="chapter-row__num">
              {String(chapter.number).padStart(2, "0")}
            </span>
            <button
              type="button"
              className={`chapter-row__title${
                state.editing?.id === chapter.id ? " is-editing" : ""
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
          eyebrow="Delete"
          title={`Delete ${state.checkedIds.length} ${
            state.checkedIds.length === 1 ? "chapter" : "chapters"
          }?`}
          subject={{
            name: story.title,
            slug: slugOf(story),
            meta: `${state.checkedIds.length} of ${story.chapters.length} selected`,
          }}
          description="The selected chapters are erased from the story, along with their rendered audio and their place in the order."
          note="This cannot be undone"
          confirmLabel="Delete chapters"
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
