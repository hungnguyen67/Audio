import { useRef } from "react";
import { FileUp } from "../../../shared/ui/icons";
import { useEditorContext } from "../model/EditorContext";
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
        message: "Unsupported format. Choose an .epub or .txt file.",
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
        className="chapter-import-file-button"
        onClick={() => fileInput.current?.click()}
        disabled={busy}
        aria-busy={state.importing}
      >
        <span className="chapter-import-file-icon">
          <FileUp size={18} />
        </span>
        <span className="chapter-import-file-copy">
          <strong>{state.importing ? "Reading the file..." : "Choose a file"}</strong>
          <small>Supports .epub and .txt · format detected automatically</small>
        </span>
      </button>
    </div>
  );
}
