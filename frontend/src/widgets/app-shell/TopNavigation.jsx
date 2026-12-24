import { Fragment } from "react";
import { Link, useLocation } from "react-router-dom";
import { ChevronRight } from "lucide-react";
import { NotificationsButton } from "./NotificationsButton";
import { UserMenu } from "./UserMenu";
import "./top-navigation.css";

// A three-route app does not need a router-aware crumb factory; the pathname
// already carries everything the bar has to say.
function crumbsFor(pathname) {
  if (pathname.startsWith("/story/")) return [{ label: "Library", to: "/library" }, { label: "Story" }];
  if (pathname.startsWith("/admin")) return [{ label: "Library", to: "/library" }, { label: "Manage stories" }];
  return [{ label: "Library" }];
}

export function TopNavigation({ collapsed, onToggleSidebar }) {
  const { pathname } = useLocation();
  const crumbs = crumbsFor(pathname);

  return (
    <nav className="navbar">
      <div className="navbar-inner">
        <div className="admin-header-leading">
          <button
            type="button"
            className="admin-sidebar-toggle"
            aria-label={collapsed ? "Open the left menu" : "Collapse the left menu"}
            aria-controls="admin-sidebar"
            aria-expanded={!collapsed}
            onClick={onToggleSidebar}
          >
            <svg
              width="20"
              height="20"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              aria-hidden="true"
            >
              <path d="M3 6h18M3 12h18M3 18h18" />
            </svg>
          </button>

          <span className="admin-crumbs">
            {crumbs.map((crumb, index) => (
              <Fragment key={crumb.label}>
                {index > 0 && <ChevronRight size={13} strokeWidth={2} aria-hidden="true" />}
                {crumb.to ? <Link to={crumb.to}>{crumb.label}</Link> : <strong>{crumb.label}</strong>}
              </Fragment>
            ))}
          </span>
        </div>

        <div className="admin-header-actions">
          <NotificationsButton />
          <span className="admin-header-divider" aria-hidden="true" />
          <UserMenu />
        </div>
      </div>
    </nav>
  );
}
