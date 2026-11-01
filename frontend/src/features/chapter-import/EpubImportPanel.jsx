import { useRef } from "react";
import { BookOpen } from "lucide-react";
import { useEditorContext } from "../chapter-editor/EditorContext";
import { useEpubImport } from "./useEpubImport";

export function EpubImportPanel() {
  const { state, busy } = useEditorContext();
  const importEpub = useEpubImport();
  const fileInput = useRef(null);

  const handleFile = (event) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (file) importEpub({ file });
  };

  return (
    <div className="chapter-import-file">
      <input
        ref={fileInput}
        type="file"
        accept=".epub,application/epub+zip"
        hidden
        onChange={handleFile}
        disabled={busy}
      />
      <button
        type="button"
        className="admin-import-txt-button"
        onClick={() => fileInput.current?.click()}
        disabled={busy}
        aria-busy={state.importing}
      >
        <span className="chapter-import-file-icon">
          <BookOpen size={18} />
        </span>
        <span className="chapter-import-file-copy">
          <strong>{state.importing ? "Đang đọc tệp EPUB..." : "Chọn tệp EPUB"}</strong>
          <small>Giữ nguyên mục lục và thứ tự chương · tối đa 50 MB</small>
        </span>
      </button>
    </div>
  );
}
