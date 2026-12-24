import { useEditorContext } from "../model/EditorContext";

export function ChapterFields() {
  const { state, dispatch } = useEditorContext();
  const { form } = state;
  const bind = (field) => ({
    value: form[field],
    onChange: (event) => dispatch({ type: "SET_FIELD", field, value: event.target.value }),
  });

  return (
    <div className="chapter-details">
      <p className="editor-label">Details</p>

      <div className="form-group">
        <label className="form-label" htmlFor="chapter-story-title">
          Story title
        </label>
        <input
          id="chapter-story-title"
          className="form-input"
          placeholder="Type or edit the story title..."
          {...bind("story")}
        />
      </div>

      <div className="form-group chapter-editor-modal__content-group">
        <label className="form-label" htmlFor="chapter-content">
          Chapter content
        </label>
        <textarea
          id="chapter-content"
          className="form-textarea chapter-editor-modal__content"
          placeholder="Paste the chapter content here..."
          {...bind("content")}
        />
      </div>
    </div>
  );
}
