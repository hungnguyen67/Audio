import { ModalHeader } from "../../../shared/ui";
import { ImportSourcePanel } from "../import/ImportSourcePanel";
import { ChapterFields } from "./ChapterFields";
import { EditorContext } from "../model/EditorContext";
import { EditorFooter } from "./EditorFooter";
import { ExistingChapters } from "./ExistingChapters";
import { useSaveChapters } from "../model/useSaveChapters";
import "./chapter-editor.css";

/** `editor` is what useChapterEditor() returns; child panels read it from the context. */
export function ChapterEditorModal({ editor }) {
  const { state, story, actions, busy } = editor;
  const submit = useSaveChapters(editor);
  if (!state.open) return null;

  const title = state.editing ? "Edit chapter" : state.storyId ? "Add chapter" : "New story";
  const eyebrow = state.editing
    ? `Chapter ${String(state.editing.number ?? 0).padStart(2, "0")}`
    : story?.title;
  const single = story ? "" : " modal--sm";
  const editing = state.editing ? " modal--editing" : "";
  const compact = !state.editing ? " modal--compact" : "";

  return (
    <EditorContext.Provider value={editor}>
      <div
        className="form-modal-backdrop"
        role="presentation"
        onMouseDown={(event) => {
          if (event.target === event.currentTarget && !busy) actions.close();
        }}
      >
        <div
          className={`form-panel chapter-editor-modal modal--shared-chrome${single}${editing}${compact}`}
          role="dialog"
          aria-modal="true"
          aria-labelledby="chapter-editor-title"
        >
          <ModalHeader
            eyebrow={eyebrow}
            title={title}
            titleId="chapter-editor-title"
            onClose={actions.close}
            closeDisabled={busy}
          />
          <div
            className={`form-modal-grid${story ? "" : " modal-grid--single"} chapter-editor-modal__grid`}
          >
            <div className="form-modal-fields chapter-editor-modal__fields">
              {!state.editing && (
                <ImportSourcePanel />
              )}
              <ChapterFields />
            </div>
            <ExistingChapters />
          </div>
          <EditorFooter onSubmit={submit} />
        </div>
      </div>
    </EditorContext.Provider>
  );
}
