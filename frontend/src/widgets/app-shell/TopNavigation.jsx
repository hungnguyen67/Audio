import { NotificationsButton } from "./NotificationsButton";
import { UserMenu } from "./UserMenu";
import "./top-navigation.css";

export function TopNavigation({
  collapsed,
  onToggleSidebar,
  darkMode,
  onToggleDarkMode,
}) {
  return (
    <nav className="navbar">
      <div className="navbar-inner">
        <div className="admin-header-leading">
          <button
            type="button"
            className="admin-sidebar-toggle"
            aria-label={
              collapsed ? "Open the left menu" : "Collapse the left menu"
            }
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
        </div>
        <div className="admin-header-actions">
          <NotificationsButton />
          <span className="admin-header-divider" aria-hidden="true" />
          <UserMenu darkMode={darkMode} onToggleDarkMode={onToggleDarkMode} />
        </div>
      </div>
    </nav>
  );
}
