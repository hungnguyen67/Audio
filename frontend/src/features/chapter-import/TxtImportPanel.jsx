import { useRef } from "react";
import { Upload } from "lucide-react";
import {
  EPISODE_CHARACTER_LIMIT,
  EPISODE_TARGET_MINUTES,
} from "../../lib/textChapters";
import { useEditorContext } from "../chapter-editor/EditorContext";
import { useTxtImport } from "./useTxtImport";

export function TxtImportPanel() {
  const { state, busy } = useEditorContext();
  const importTxt = useTxtImport();
  const fileInput = useRef(null);

  const handleFile = (event) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (file) importTxt({ file });
  };

  return (
    <div className="chapter-import-file">
      <input
        ref={fileInput}
        type="file"
        accept=".txt,text/plain"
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
          <Upload size={18} />
        </span>
        <span className="chapter-import-file-copy">
          <strong>{state.importing ? "Đang đọc tệp TXT..." : "Chọn tệp TXT"}</strong>
          <small>
            Chia khoảng {EPISODE_TARGET_MINUTES} phút/tập
            (~{EPISODE_CHARACTER_LIMIT.toLocaleString("vi-VN")} ký tự) · tự đánh số tập
          </small>
        </span>
      </button>
    </div>
  );
}
