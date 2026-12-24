import { Trash2 } from "lucide-react";
import "../../shared/ui/DataTable/data-table.css";

export function StoriesTable({ stories, onOpenStory, onDeleteStory }) {
  return (
    <div className="section-card">
      <div className="section-head section-toolbar">
        <div>
          <div className="section-title">Story list</div>
          <div className="section-sub">{stories.length} {stories.length === 1 ? "story" : "stories"}</div>
        </div>
      </div>

      <div className="adm-tbl">
        {stories.length > 0 && (
          <div className="dt-head">
            <span>#</span>
            <span>Story title</span>
            <span>Chapters</span>
            <span className="story-actions-heading">Actions</span>
          </div>
        )}

        {stories.length === 0 ? (
          <div className="empty-state admin-stories-empty">
            <p>No stories yet.</p>
          </div>
        ) : (
          stories.map((story, index) => (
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
              <span className="row-num">{String(index + 1).padStart(2, "0")}</span>
              <span className="row-title">{story.title}</span>
              <span className="row-meta">{story.chapters.length} {story.chapters.length === 1 ? "chapter" : "chapters"}</span>
              <span className="row-action">
                <button
                  type="button"
                  className="story-delete-button"
                  aria-label={`Delete the story ${story.title}`}
                  title="Delete story"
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
    </div>
  );
}
