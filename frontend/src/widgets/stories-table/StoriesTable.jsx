import { Trash2 } from "lucide-react";
import { Pagination } from "../../shared/ui";
import "../../shared/ui/DataTable/data-table.css";

export function StoriesTable({
  stories,
  page,
  pageSize,
  onPageChange,
  onOpenStory,
  onDeleteStory,
}) {
  const rows = stories.slice((page - 1) * pageSize, page * pageSize);

  return (
    <div className="section-card">
      <div className="section-head section-toolbar">
        <div>
          <div className="section-title">Danh sách truyện</div>
          <div className="section-sub">{stories.length} đầu truyện</div>
        </div>
      </div>

      <div className="adm-tbl">
        {stories.length > 0 && (
          <div className="dt-head">
            <span>#</span>
            <span>Tên truyện</span>
            <span>Số chương</span>
            <span className="story-actions-heading">Thao tác</span>
          </div>
        )}

        {stories.length === 0 ? (
          <div className="empty-state admin-stories-empty">
            <p>Chưa có truyện nào.</p>
          </div>
        ) : (
          rows.map((story, index) => (
            <div
              key={story.id}
              className="dt-row"
              role="button"
              tabIndex={0}
              onClick={() => onOpenStory(story)}
              onKeyDown={(event) => {
                if (
                  event.target === event.currentTarget &&
                  (event.key === "Enter" || event.key === " ")
                ) {
                  event.preventDefault();
                  onOpenStory(story);
                }
              }}
            >
              <span className="row-num">{String((page - 1) * pageSize + index + 1).padStart(2, "0")}</span>
              <span className="row-title">{story.title}</span>
              <span className="row-meta">{story.chapters.length} chương</span>
              <span className="row-action">
                <button
                  type="button"
                  className="story-delete-button"
                  aria-label={`Xóa truyện ${story.title}`}
                  title="Xóa truyện"
                  onClick={(event) => {
                    event.stopPropagation();
                    onDeleteStory(story);
                  }}
                >
                  <Trash2 size={14} aria-hidden="true" />
                </button>
              </span>
            </div>
          ))
        )}
      </div>

      {stories.length > 0 && (
        <Pagination
          total={stories.length}
          page={page}
          pageSize={pageSize}
          onPageChange={onPageChange}
          summaryOnLeft
        />
      )}
    </div>
  );
}
