import { Link, useRouter } from "../../app/router";
import { useStories } from "../../entities/story";
import { AccountBadge } from "./AccountBadge";
import "./sidebar.css";

// Silhouettes come from the design config, so the nav keeps its exact look.
const ICONS = {
  library: "M4 5h6v14H4zM14 5h6v9h-6z",
  settings:
    "M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6ZM19.4 15a1.7 1.7 0 0 0 .3 1.9l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-2.9 1.2 2 2 0 1 1-4 0 1.7 1.7 0 0 0-2.9-1.2l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1A1.7 1.7 0 0 0 3 15a2 2 0 1 1 0-4 1.7 1.7 0 0 0 1.5-2.6l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1A1.7 1.7 0 0 0 10 4.6a2 2 0 1 1 4 0 1.7 1.7 0 0 0 2.6 1.2l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1A1.7 1.7 0 0 0 21 11a2 2 0 1 1 0 4Z",
};

const ITEMS = [
  { key: "library", label: "Library", to: "/library" },
  { key: "settings", label: "Settings" },
];

export function Sidebar() {
  const { items: stories } = useStories();
  const { pathname } = useRouter();

  return (
    <aside className="sidebar">
      <div className="sb-brand">
        <img className="brand-mark" src="/logo.png" alt="" aria-hidden="true" />
        <span className="brand-text">
          <span className="brand-word">
            Audio <em>Story</em>
            <span className="brand-dot" aria-hidden="true">
              .
            </span>
          </span>
          <span className="brand-sub">Listening studio</span>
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
              {to === "/library" && stories.length > 0 && <span className="nav-count">{stories.length}</span>}
            </>
          );
          return to ? (
            <Link
              key={key}
              to={to}
              className="nav-item"
              title={label}
              aria-current={pathname.startsWith(to) ? "page" : undefined}
            >
              {body}
            </Link>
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
