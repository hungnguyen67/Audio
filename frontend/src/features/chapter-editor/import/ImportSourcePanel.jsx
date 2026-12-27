import { useEditorContext } from "../model/EditorContext";
import { FileImportPanel } from "./FileImportPanel";
import "./import-panel.css";

export function ImportSourcePanel() {
  const { state } = useEditorContext();
  const imported =
    state.pending.fromEpub || state.pending.fromTxt || state.pending.chapters.length > 0;

  return (
    <section className="chapter-import-panel" aria-label="Import chapters">
      <div className="chapter-import-heading">
        <h2>Import</h2>
        {imported && (
          <span className="chapter-import-count" role="status">
            {state.pending.chapters.length} {state.pending.fromEpub || state.pending.fromTxt ? "episode" : "chapter"} read
          </span>
        )}
      </div>
      <div id="chapter-import-content" className="chapter-import-content">
        <FileImportPanel />
      </div>
    </section>
  );
}
