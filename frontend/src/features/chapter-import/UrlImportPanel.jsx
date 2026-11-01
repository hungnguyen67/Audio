import { STORAGE_KEYS, usePersistentState } from "../../lib/storage";
import { useEditorContext } from "../chapter-editor/EditorContext";
import { useUrlImport } from "./useUrlImport";

export function UrlImportPanel() {
  const { state, busy } = useEditorContext();
  const importFromUrl = useUrlImport();
  const [url, setUrl] = usePersistentState(STORAGE_KEYS.importUrl, "");

  return (
    <div className="admin-import-controls">
      <div className="admin-import-url">
        <label className="form-label" htmlFor="chapter-source-url">
          Lấy chương từ link
        </label>
        <input
          id="chapter-source-url"
          className="form-input"
          type="url"
          value={url}
          onChange={(event) => setUrl(event.target.value)}
          placeholder="Dán link chương tại đây"
          disabled={busy}
        />
      </div>
      <button
        type="button"
        className="btn btn-outline"
        onClick={() => importFromUrl({ url })}
        disabled={busy}
      >
        {state.importing ? "Đang lấy..." : "Lấy chương"}
      </button>
    </div>
  );
}
