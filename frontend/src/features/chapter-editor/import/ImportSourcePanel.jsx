import { useState } from "react";
import { FileText, Link2 } from "lucide-react";
import { useEditorContext } from "../model/EditorContext";
import { FileImportPanel } from "./FileImportPanel";
import { UrlImportPanel } from "./UrlImportPanel";
import "./import-panel.css";
import "../ui/chapter-editor.css";

export function ImportSourcePanel() {
  const { state, busy } = useEditorContext();
  const [source, setSource] = useState("file");
  const imported =
    state.pending.fromEpub ||
    state.pending.fromTxt ||
    state.pending.fromUrl ||
    state.pending.chapters.length > 0;

  return (
    <section className="chapter-import-panel" aria-label="Nhập chương">
      <div className="chapter-import-heading">
        <div>
          <h2>Nhập chương</h2>
          <p>Chọn cách bạn muốn thêm nội dung</p>
        </div>
        <div className="chapter-import-heading-actions">
          {imported && (
            <span className="chapter-import-count" role="status">
              {state.pending.chapters.length}{" "}
              {state.pending.fromEpub || state.pending.fromTxt || state.pending.fromUrl
                ? "tập"
                : "chương"}{" "}
              đã đọc
            </span>
          )}
          <div className="chapter-import-tabs" role="tablist" aria-label="Nguồn nhập">
            <button
              type="button"
              role="tab"
              id="chapter-import-tab-file"
              aria-selected={source === "file"}
              aria-controls="chapter-import-content"
              className={`chapter-import-tab${source === "file" ? " is-active" : ""}`}
              onClick={() => setSource("file")}
              disabled={busy}
            >
              <FileText size={15} />
              Tệp
            </button>
            <button
              type="button"
              role="tab"
              id="chapter-import-tab-url"
              aria-selected={source === "url"}
              aria-controls="chapter-import-content"
              className={`chapter-import-tab${source === "url" ? " is-active" : ""}`}
              onClick={() => setSource("url")}
              disabled={busy}
            >
              <Link2 size={15} />
              Link
            </button>
          </div>
        </div>
      </div>
      <div
        id="chapter-import-content"
        className="chapter-import-content"
        role="tabpanel"
        aria-labelledby={`chapter-import-tab-${source}`}
      >
        {source === "file" && (
          <FileImportPanel />
        )}
        {source === "url" && <UrlImportPanel />}
      </div>
    </section>
  );
}
