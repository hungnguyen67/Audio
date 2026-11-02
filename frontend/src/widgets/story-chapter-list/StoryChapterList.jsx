import { Pagination } from "../../shared/ui";
import "../../shared/ui/DataTable/data-table.css";

export function StoryChapterList({
  chapters,
  totalChapters,
  selectedChapterId,
  lastListenedChapter,
  page,
  pageSize,
  onPageChange,
  onSelectChapter,
}) {
  return (
    <div className="section-card">
      <div className="section-head">
        <div>
          <div className="section-title">Danh sách chương</div>
          <div className="section-sub">{totalChapters} chương</div>
        </div>
      </div>

      <div className="ch-tbl">
        {chapters.map((chapter) => (
          <div
            key={chapter.id}
            className={`dt-row${selectedChapterId === chapter.id ? " active" : ""}${lastListenedChapter === chapter.number ? " progress" : ""}`}
            role="button"
            tabIndex={0}
            onClick={() => onSelectChapter(chapter)}
            onKeyDown={(event) => {
              if (event.key === "Enter" || event.key === " ") {
                event.preventDefault();
                onSelectChapter(chapter);
              }
            }}
          >
            <span className="row-num">
              {String(chapter.number).padStart(2, "0")}
            </span>
            <div style={{ overflow: "hidden" }}>
              <div className="ch-title">{chapter.title}</div>
            </div>
          </div>
        ))}
      </div>
      <Pagination
        total={totalChapters}
        page={page}
        pageSize={pageSize}
        onPageChange={onPageChange}
        summaryOnLeft
      />
    </div>
  );
}
