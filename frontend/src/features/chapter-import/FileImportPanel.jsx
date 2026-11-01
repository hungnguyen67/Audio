import { useRef } from "react";
import { FileUp } from "lucide-react";
import { useEditorContext } from "../chapter-editor/EditorContext";
import { useEpubImport } from "./useEpubImport";
import { useTxtImport } from "./useTxtImport";

export function FileImportPanel() {
  const { state, busy, dispatch } = useEditorContext();
  const importEpub = useEpubImport();
  const importTxt = useTxtImport();
  const fileInput = useRef(null);

  const handleFile = (event) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;

    if (/\.epub$/i.test(file.name)) {
      importEpub({ file });
    } else if (/\.txt$/i.test(file.name)) {
      importTxt({ file });
    } else {
      dispatch({
        type: "IMPORT_FINISH",
        message: "Định dạng chưa hỗ trợ. Hãy chọn tệp .epub hoặc .txt.",
      });
    }
  };

  return (
    <div className="chapter-import-file">
      <input
        ref={fileInput}
        type="file"
        accept=".epub,.txt,application/epub+zip,text/plain"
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
          <FileUp size={18} />
        </span>
        <span className="chapter-import-file-copy">
          <strong>{state.importing ? "Đang đọc tệp..." : "Chọn tệp"}</strong>
          <small>Hỗ trợ .epub và .txt · tự nhận dạng định dạng</small>
        </span>
      </button>
    </div>
  );
}
