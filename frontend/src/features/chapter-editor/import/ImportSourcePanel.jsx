import { useState } from "react";
import { FileText, Link2 } from "lucide-react";
import { Segmented } from "../../../shared/ui";
import { useEditorContext } from "../model/EditorContext";
import { FileImportPanel } from "./FileImportPanel";
import { UrlImportPanel } from "./UrlImportPanel";
import "./import-panel.css";

const SOURCES = [
  {
    id: "file",
    label: "File",
    icon: <FileText size={14} aria-hidden="true" />,
    tabId: "chapter-import-tab-file",
    controls: "chapter-import-content",
  },
  {
    id: "url",
    label: "Link",
    icon: <Link2 size={14} aria-hidden="true" />,
    tabId: "chapter-import-tab-url",
    controls: "chapter-import-content",
  },
];

export function ImportSourcePanel() {
  const { state, busy } = useEditorContext();
  const [source, setSource] = useState("file");
  const imported =
    state.pending.fromEpub ||
    state.pending.fromTxt ||
    state.pending.fromUrl ||
    state.pending.chapters.length > 0;

  return (
    <section className="chapter-import-panel" aria-label="Import chapters">
      <div className="chapter-import-heading">
        <h2>Import</h2>
        <div className="chapter-import-heading-actions">
          {imported && (
            <span className="chapter-import-count" role="status">
              {state.pending.chapters.length}{" "}
              {state.pending.fromEpub || state.pending.fromTxt || state.pending.fromUrl
                ? "episode"
                : "chapter"}{" "}
              read
            </span>
          )}
          <Segmented
            className="chapter-import-tabs"
            size="sm"
            label="Import source"
            value={source}
            options={SOURCES}
            onChange={setSource}
            disabled={busy}
          />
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
