import { STORAGE_KEYS, usePersistentState } from "../../../shared/lib/storage";
import { useEditorContext } from "../model/EditorContext";
import { useUrlImport } from "./useUrlImport";

export function UrlImportPanel() {
  const { state, busy } = useEditorContext();
  const { importFromUrl, cancel } = useUrlImport();
  const [url, setUrl] = usePersistentState(STORAGE_KEYS.importUrl, "");

  return (
    <div className="admin-import-controls">
      <div className="admin-import-url">
        <input
          id="chapter-source-url"
          className="form-input"
          type="url"
          aria-label="Chapter link"
          value={url}
          onChange={(event) => setUrl(event.target.value)}
          placeholder="Paste the chapter link here"
          disabled={busy}
        />
      </div>
      {state.importing ? (
        <button type="button" className="btn btn-outline" onClick={cancel}>
          Stop
        </button>
      ) : (
        <button
          type="button"
          className="btn btn-outline"
          onClick={() => importFromUrl({ url })}
          disabled={busy}
        >
          Fetch chapter
        </button>
      )}
    </div>
  );
}
