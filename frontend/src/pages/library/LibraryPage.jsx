import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useSelector } from "react-redux";
import { ArrowUpRight, Plus, Search } from "lucide-react";
import {
  selectStories,
  selectStoriesError,
  selectStoriesStatus,
} from "../../entities/story";
import { PageHero, Pagination } from "../../shared/ui";
import { coverStyle } from "../../shared/lib/storyCover";
import { usePlayer } from "../../features/audio-player";
import "./library.css";
import "../../shared/ui/Button/button.css";

const PAGE_SIZE = 6;

const FILTERS = [
  { id: "all", label: "All" },
  { id: "listening", label: "Listening" },
  { id: "audio", label: "With audio" },
];

export function LibraryPage() {
  const stories = useSelector(selectStories);
  const status = useSelector(selectStoriesStatus);
  const error = useSelector(selectStoriesError);
  const { current } = usePlayer();
  const [page, setPage] = useState(1);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState("all");

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    const rows = stories.filter((story) => {
      if (filter === "listening" && story.id !== current?.storyId) return false;
      if (filter === "audio" && !story.chapters.some((chapter) => chapter.audioUrl)) return false;
      return !needle || story.title.toLowerCase().includes(needle);
    });
    // The story you are listening to always leads the grid.
    return current
      ? [...rows.filter((s) => s.id === current.storyId), ...rows.filter((s) => s.id !== current.storyId)]
      : rows;
  }, [stories, filter, query, current]);

  const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const visibleStories = filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  useEffect(() => setPage(1), [filter, query, current?.storyId]);

  return (
    <section className="library-page">
      <PageHero
        title="Story library"
        description={
          stories.length
            ? `${stories.length} ${stories.length === 1 ? "story" : "stories"} · ${stories.reduce((sum, story) => sum + story.chapters.length, 0)} chapters ready to play`
            : "Every story you add shows up here."
        }
        actions={
          <label className="lib-search">
            <Search size={15} strokeWidth={2} aria-hidden="true" />
            <input
              type="search"
              value={query}
              placeholder="Search stories"
              aria-label="Search stories"
              onChange={(event) => setQuery(event.target.value)}
            />
          </label>
        }
      >
        <div className="lib-chips" role="tablist" aria-label="Filter stories">
          {FILTERS.map((entry) => {
            const count =
              entry.id === "all"
                ? stories.length
                : entry.id === "listening"
                  ? stories.filter((story) => story.id === current?.storyId).length
                  : stories.filter((story) => story.chapters.some((c) => c.audioUrl)).length;
            return (
              <button
                key={entry.id}
                type="button"
                role="tab"
                aria-selected={filter === entry.id}
                className={`lib-chip${filter === entry.id ? " is-active" : ""}`}
                onClick={() => setFilter(entry.id)}
              >
                {entry.label}
                <span>{count}</span>
              </button>
            );
          })}
        </div>
        <span className="lib-count">
          {filtered.length} {filtered.length === 1 ? "result" : "results"}
        </span>
      </PageHero>

      {visibleStories.length ? (
        <div className="story-grid">
          {visibleStories.map((story) => {
            const isCurrent = story.id === current?.storyId;
            return (
              <Link
                key={story.id}
                to={`/story/${story.id}`}
                className={`story-card${isCurrent ? " is-current" : ""}`}
                style={coverStyle(story.id)}
              >
                <span className="story-card-cover">
                  <span className="story-card-tag">
                    {story.chapters.length} {story.chapters.length === 1 ? "chapter" : "chapters"}
                  </span>
                  {isCurrent && <span className="story-card-state">Listening</span>}
                  <span className="story-card-glyph" aria-hidden="true" />
                </span>
                <span className="story-card-body">
                  <span className="story-card-title">{story.title}</span>
                  <span className="story-card-meta">
                    {story.chapters.some((chapter) => chapter.audioUrl) ? "Audio ready" : "No audio yet"}
                    {" · "}
                    {isCurrent ? "In your player" : "Not started"}
                  </span>
                  <span className="story-card-foot">
                    <code>{story.id.slice(0, 12)}</code>
                    <ArrowUpRight size={14} strokeWidth={2} aria-hidden="true" />
                  </span>
                </span>
              </Link>
            );
          })}

          <Link to="/admin" className="story-card story-card--new">
            <span className="story-card-new-inner">
              <Plus size={18} strokeWidth={2} aria-hidden="true" />
              <span>New story</span>
            </span>
          </Link>
        </div>
      ) : (
        <div className={`empty-state lib-empty${error ? " has-error" : ""}`} role={error ? "alert" : "status"}>
          {error
            ? error
            : status === "loading" || status === "idle"
              ? "Loading the story library..."
              : stories.length
                ? "No story matches these filters."
                : "No stories yet. Add your first one from Manage stories."}
        </div>
      )}

      {pageCount > 1 && (
        <Pagination
          total={filtered.length}
          page={page}
          pageSize={PAGE_SIZE}
          onPageChange={setPage}
          summaryOnLeft
        />
      )}
    </section>
  );
}
