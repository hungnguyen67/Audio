import { useMemo, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useSelector } from "react-redux";
import { Plus, Search } from "lucide-react";
import { selectStories, selectStoriesStatus } from "../../entities/story";
import { usePlayer } from "../../features/audio-player/model/usePlayer";
import { coverStyle } from "../../shared/lib/storyCover";
import { slugOf } from "../../shared/lib/slug";
import "./library.css";

const FILTERS = [
  { id: "all", label: "All" },
  { id: "ready", label: "With audio" },
  { id: "draft", label: "Drafts" },
];

const withAudio = (story) => story.chapters.filter((chapter) => chapter.audioCount).length;

export function LibraryPage() {
  const stories = useSelector(selectStories);
  const status = useSelector(selectStoriesStatus);
  const { current } = usePlayer();
  const navigate = useNavigate();

  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState("all");
  const [order, setOrder] = useState("newest");
  const searchRef = useRef(null);

  const onSearchKeyDown = (event) => {
    if (event.key === "/" && document.activeElement !== searchRef.current) {
      event.preventDefault();
      searchRef.current?.focus();
    }
  };

  const shown = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return stories
      .filter((story) => {
        if (filter === "ready" && withAudio(story) === 0) return false;
        if (filter === "draft" && withAudio(story) > 0) return false;
        if (!needle) return true;
        return `${story.title} ${slugOf(story)}`.toLowerCase().includes(needle);
      })
      .sort((left, right) =>
        order === "title" ? left.title.localeCompare(right.title) : 0,
      );
  }, [stories, query, filter, order]);

  const readyTotal = stories.reduce((sum, story) => sum + withAudio(story), 0);
  const chapterTotal = stories.reduce((sum, story) => sum + story.chapters.length, 0);

  return (
    <div className="library" onKeyDown={onSearchKeyDown}>
      <div className="content-head">
        <div>
          <h1>Story library</h1>
          <p className="lede">
            {stories.length} {stories.length === 1 ? "story" : "stories"} · {chapterTotal} chapters,{" "}
            {readyTotal} with audio
          </p>
        </div>

        <div className="search">
          <Search size={16} strokeWidth={1.8} aria-hidden="true" />
          <input
            ref={searchRef}
            type="search"
            value={query}
            placeholder="Search stories"
            aria-label="Search stories"
            onChange={(event) => setQuery(event.target.value)}
          />
          <kbd>/</kbd>
        </div>
      </div>

      <div className="toolbar">
        {FILTERS.map((item) => (
          <button
            key={item.id}
            type="button"
            className="chip"
            aria-pressed={filter === item.id}
            onClick={() => setFilter(item.id)}
          >
            {item.label}
            {item.id === "all" && <b>{stories.length}</b>}
          </button>
        ))}

        <span className="toolbar-spacer" />

        <label className="sort">
          <select
            value={order}
            aria-label="Sort stories"
            onChange={(event) => setOrder(event.target.value)}
          >
            <option value="newest">Recently added</option>
            <option value="title">Title A–Z</option>
          </select>
        </label>
      </div>

      {status === "failed" && <p className="lib-note">Could not load the library. Reload the page.</p>}

      <div className="grid">
        {shown.map((story) => {
          const ready = withAudio(story);
          const listening = current?.storyId === story.id;
          return (
            <article key={story.id} className={`card${listening ? " is-live" : ""}`}>
              <div className="cover" style={coverStyle(story.id)}>
                <span className="cover-tag">
                  {story.chapters.length} {story.chapters.length === 1 ? "chapter" : "chapters"}
                </span>
                {listening && <span className="cover-state">Listening</span>}
              </div>

              <h3 className="card-title">
                <Link to={`/story/${story.id}`}>{story.title}</Link>
              </h3>
              <p className="card-meta">
                {story.chapters.length} {story.chapters.length === 1 ? "chapter" : "chapters"} ·{" "}
                {ready} with audio
              </p>

              <div className="card-foot">
                <span className="slug">{slugOf(story)}</span>
                <button
                  type="button"
                  className="card-manage"
                  onClick={() => navigate("/admin")}
                  aria-label={`Manage ${story.title}`}
                  title="Manage chapters"
                >
                  ⋯
                </button>
              </div>
            </article>
          );
        })}

        <Link to="/admin" className="new-tile">
          <Plus size={18} strokeWidth={1.8} aria-hidden="true" />
          <span>New story</span>
        </Link>
      </div>

      {status === "succeeded" && shown.length === 0 && (
        <p className="lib-note">
          {stories.length === 0
            ? "The library is empty. Create your first story to start listening."
            : query
              ? "No story matches this search."
              : "No story in this filter."}
        </p>
      )}
    </div>
  );
}
