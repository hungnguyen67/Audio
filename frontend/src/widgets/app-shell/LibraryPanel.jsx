import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useSelector } from "react-redux";
import { Plus, Search } from "lucide-react";
import { selectStories, selectStoriesError, selectStoriesStatus } from "../../entities/story";
import { coverStyle } from "../../shared/lib/storyCover";
import { usePlayer } from "../../features/audio-player";
import "./library-panel.css";

const CHIPS = [
  { id: "all", label: "All" },
  { id: "listening", label: "Listening" },
  { id: "audio", label: "With audio" },
];

const hasAudio = (story) => story.chapters.some((chapter) => chapter.audioUrl);

/** 304px library column: search, filters, one row per story. */
export function LibraryPanel() {
  const stories = useSelector(selectStories);
  const status = useSelector(selectStoriesStatus);
  const error = useSelector(selectStoriesError);
  const { current } = usePlayer();
  const { storyId } = useParams();
  const [query, setQuery] = useState("");
  const [chip, setChip] = useState("all");
  const searchRef = useRef(null);

  // "/" jumps to the search field, as the design documents
  useEffect(() => {
    const onKey = (event) => {
      if (event.key !== "/" || event.metaKey || event.ctrlKey) return;
      const tag = document.activeElement?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA") return;
      event.preventDefault();
      searchRef.current?.focus();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const rows = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return stories.filter((story) => {
      if (chip === "listening" && story.id !== current?.storyId) return false;
      if (chip === "audio" && !hasAudio(story)) return false;
      return !needle || story.title.toLowerCase().includes(needle);
    });
  }, [stories, query, chip, current]);

  const activeId = storyId ?? current?.storyId;

  return (
    <aside className="library-panel" aria-label="Story library">
      <div className="lib-head">
        <span className="lib-title">Library</span>
        <span className="lib-count">
          {stories.length} {stories.length === 1 ? "item" : "items"}
        </span>
        <Link to="/admin" className="icon-btn lib-add" aria-label="New story" title="New story">
          <Plus size={15} strokeWidth={2} />
        </Link>
      </div>

      <label className="lib-search">
        <Search size={14} strokeWidth={2} aria-hidden="true" />
        <input
          ref={searchRef}
          type="search"
          value={query}
          placeholder="Search stories…"
          aria-label="Search the library"
          onChange={(event) => setQuery(event.target.value)}
        />
        <span className="kbd">/</span>
      </label>

      <div className="chips" role="group" aria-label="Filter the library">
        {CHIPS.map((entry) => (
          <button
            key={entry.id}
            type="button"
            className="chip"
            aria-pressed={chip === entry.id}
            onClick={() => setChip(entry.id)}
          >
            {entry.label}
          </button>
        ))}
      </div>

      <div className="tracklist">
        {rows.map((story) => {
          const isActive = story.id === activeId;
          const chapters = story.chapters.length;
          return (
            <Link
              key={story.id}
              to={`/story/${story.id}`}
              className="track"
              aria-current={isActive ? "true" : undefined}
            >
              <span className="track-art" style={coverStyle(story.id)} />
              <span className="track-body">
                <span className="track-title">{story.title}</span>
                <span className="track-meta">
                  {chapters} {chapters === 1 ? "chapter" : "chapters"}
                  {hasAudio(story) ? " · audio ready" : " · no audio"}
                  {isActive && <span className="track-live">playing</span>}
                </span>
              </span>
            </Link>
          );
        })}

        {!rows.length && (
          <p className="tracklist-empty" role={error ? "alert" : "status"}>
            {error
              ? error
              : status === "loading" || status === "idle"
                ? "Loading the library…"
                : stories.length
                  ? "No story matches this filter."
                  : "No stories yet."}
          </p>
        )}
      </div>
    </aside>
  );
}
