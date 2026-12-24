import { useEffect, useRef, useState } from "react";
import {
  ChevronDown,
  LogOut,
  Moon,
  Settings,
  Sun,
  UserRound,
} from "lucide-react";
import { toast } from "../../shared/ui";
import "./user-menu.css";

export function UserMenu({ darkMode, onToggleDarkMode }) {
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const userMenuRef = useRef(null);

  useEffect(() => {
    if (!userMenuOpen) return undefined;

    function handlePointerDown(event) {
      if (!userMenuRef.current?.contains(event.target)) {
        setUserMenuOpen(false);
      }
    }

    function handleKeyDown(event) {
      if (event.key === "Escape") {
        setUserMenuOpen(false);
      }
    }

    document.addEventListener("pointerdown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [userMenuOpen]);

  function showUnavailableMessage(feature) {
    setUserMenuOpen(false);
    toast.info(feature, "This feature is not available yet.");
  }

  return (
    <div className="admin-user-menu" ref={userMenuRef}>
      <button
        type="button"
        className="admin-user-trigger"
        aria-label="Open the account menu"
        aria-expanded={userMenuOpen}
        aria-haspopup="true"
        aria-controls="admin-user-dropdown"
        onClick={() => setUserMenuOpen((isOpen) => !isOpen)}
      >
        <span className="admin-user-avatar" aria-hidden="true">
          HN
        </span>
        <span className="admin-user-details">
          <span className="admin-user-name">Hung Nguyen</span>
          <span className="admin-user-role">Admin</span>
        </span>
        <ChevronDown
          className={`admin-user-chevron${userMenuOpen ? " is-open" : ""}`}
          size={16}
          aria-hidden="true"
        />
      </button>
      {userMenuOpen && (
        <div
          className="admin-user-dropdown"
          id="admin-user-dropdown"
          aria-label="Account menu"
        >
          <div className="admin-user-dropdown-header">
            <span className="admin-user-dropdown-avatar" aria-hidden="true">
              HN
            </span>
            <span className="admin-user-dropdown-identity">
              <span className="admin-user-dropdown-name-row">
                <strong>Hung Nguyen</strong>
              </span>
              <span className="admin-user-email">hung.audio@gmail.com</span>
            </span>
          </div>
          <div className="admin-user-dropdown-actions">
            <button
              type="button"
              className="admin-user-dropdown-item"
              onClick={() => showUnavailableMessage("Profile")}
            >
              <span className="admin-user-dropdown-icon">
                <UserRound size={13} aria-hidden="true" />
              </span>
              <span>Profile &amp; account</span>
            </button>
            <button
              type="button"
              className="admin-user-dropdown-item"
              onClick={() => showUnavailableMessage("Studio settings")}
            >
              <span className="admin-user-dropdown-icon">
                <Settings size={13} aria-hidden="true" />
              </span>
              <span>Studio settings</span>
            </button>
            <button
              type="button"
              className="admin-user-dropdown-item admin-theme-toggle"
              role="switch"
              aria-checked={darkMode}
              onClick={onToggleDarkMode}
            >
              <span className="admin-theme-label">
                <span className="admin-user-dropdown-icon is-theme">
                  {darkMode ? (
                    <Sun size={13} aria-hidden="true" />
                  ) : (
                    <Moon size={13} aria-hidden="true" />
                  )}
                </span>
                <span className="admin-theme-copy">
                  <span>Dark mode</span>
                  <span className="admin-theme-status">
                    {darkMode ? "On" : "Off"}
                  </span>
                </span>
              </span>
              <span
                className={`admin-theme-switch${darkMode ? " is-on" : ""}`}
                aria-hidden="true"
              >
                <span />
              </span>
            </button>
          </div>
          <div className="admin-user-dropdown-footer">
            <button
              type="button"
              className="admin-user-dropdown-item is-logout"
              onClick={() => showUnavailableMessage("Sign out")}
            >
              <span className="admin-user-dropdown-icon is-logout">
                <LogOut size={13} aria-hidden="true" />
              </span>
              <span>Sign out</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
