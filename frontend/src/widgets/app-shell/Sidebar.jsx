import { NavLink } from "react-router-dom";
import { useSelector } from "react-redux";
import { selectStories } from "../../entities/story";
import { VOICES } from "../../features/audio-player/config";
import { AccountBadge } from "./AccountBadge";
import "./sidebar.css";

// Silhouettes come from the design config, so the nav keeps its exact look.
const ICONS = {
  library: "M4 5h6v14H4zM14 5h6v9h-6z",
  chapters: "M5 4h11l3 3v13H5zM8 9h8M8 13h8M8 17h5",
  voices:
    "M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6ZM12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M18.4 5.6l-2.1 2.1M7.7 16.3l-2.1 2.1",
  downloads: "M12 3l9 5-9 5-9-5 9-5ZM3 13l9 5 9-5",
  settings:
    "M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6ZM19.4 15a1.7 1.7 0 0 0 .3 1.9l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-2.9 1.2 2 2 0 1 1-4 0 1.7 1.7 0 0 0-2.9-1.2l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1A1.7 1.7 0 0 0 3 15a2 2 0 1 1 0-4 1.7 1.7 0 0 0 1.5-2.6l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1A1.7 1.7 0 0 0 10 4.6a2 2 0 1 1 4 0 1.7 1.7 0 0 0 2.6 1.2l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1A1.7 1.7 0 0 0 21 11a2 2 0 1 1 0 4Z",
};

const ITEMS = [
  { key: "library", label: "Library", to: "/library" },
  { key: "chapters", label: "Chapters" },
  { key: "voices", label: "Voices" },
  { key: "downloads", label: "Downloads" },
  { key: "settings", label: "Settings" },
];

export function Sidebar() {
  const stories = useSelector(selectStories);
  const chapters = stories.reduce((total, story) => total + (story.chapters?.length ?? 0), 0);
  const counts = {
    library: stories.length,
    chapters,
    voices: VOICES.length,
    downloads: stories.filter((story) => story.chapters?.some((one) => one.audioCount || one.audioUrl)).length,
  };

  return (
    <aside className="sidebar">
      <div className="sb-brand">
        <span className="brand-mark" aria-hidden="true">
          AS
        </span>
        <span className="brand-text">
          <b>Audio Story</b>
          <span>Studio</span>
        </span>
      </div>

      <nav className="sb-nav" aria-label="Workspace">
        <p className="nav-label">Workspace</p>
        {ITEMS.map(({ key, label, to }) => {
          const body = (
            <>
              <svg className="ico" viewBox="0 0 24 24" aria-hidden="true">
                <path d={ICONS[key]} />
              </svg>
              <span className="nav-text">{label}</span>
              {counts[key] > 0 && <span className="nav-count">{counts[key]}</span>}
            </>
          );
          return to ? (
            <NavLink key={key} to={to} className="nav-item" title={label}>
              {body}
            </NavLink>
          ) : (
            /* The config's rows are all live, so they all take a hover; ours have
               no page yet, which `aria-disabled` says without killing the hover. */
            <button
              key={key}
              type="button"
              className="nav-item"
              aria-disabled="true"
              title={`${label} · not in this build yet`}
            >
              {body}
            </button>
          );
        })}
      </nav>

      <div className="sb-foot">
        <AccountBadge />
      </div>
    </aside>
  );
}
