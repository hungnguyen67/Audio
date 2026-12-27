import { Link, useRouter } from "../../app/router";
import { useStories } from "../../entities/story";
import { AccountBadge } from "./AccountBadge";
import "./sidebar.css";

// Silhouettes come from the design config, so the nav keeps its exact look.
const ICONS = { library: "M4 5h6v14H4zM14 5h6v9h-6z" };

const ITEMS = [{ key: "library", label: "Library", to: "/library" }];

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
        {ITEMS.map(({ key, label, to }) => (
          <Link
            key={key}
            to={to}
            className="nav-item"
            title={label}
            aria-current={pathname.startsWith(to) ? "page" : undefined}
          >
            <svg className="ico" viewBox="0 0 24 24" aria-hidden="true">
              <path d={ICONS[key]} />
            </svg>
            <span className="nav-text">{label}</span>
            {stories.length > 0 && <span className="nav-count">{stories.length}</span>}
          </Link>
        ))}
      </nav>

      <div className="sb-foot">
        <AccountBadge />
      </div>
    </aside>
  );
}

