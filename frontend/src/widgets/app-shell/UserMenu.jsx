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
    toast.info(feature, "Tính năng này chưa được triển khai.");
  }

  return (
    <div className="admin-user-menu" ref={userMenuRef}>
      <button
        type="button"
        className="admin-user-trigger"
        aria-label="Mở menu tài khoản Nguyễn Hưng"
        aria-expanded={userMenuOpen}
        aria-haspopup="true"
        aria-controls="admin-user-dropdown"
        onClick={() => setUserMenuOpen((isOpen) => !isOpen)}
      >
        <span className="admin-user-avatar" aria-hidden="true">
          HN
        </span>
        <span className="admin-user-details">
          <span className="admin-user-name">Nguyễn Hưng</span>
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
          aria-label="Menu tài khoản"
        >
          <div className="admin-user-dropdown-header">
            <span className="admin-user-dropdown-avatar" aria-hidden="true">
              HN
            </span>
            <span className="admin-user-dropdown-identity">
              <span className="admin-user-dropdown-name-row">
                <strong>Hưng Nguyễn</strong>
              </span>
              <span className="admin-user-email">hung.audio@gmail.com</span>
            </span>
          </div>
          <div className="admin-user-dropdown-actions">
            <button
              type="button"
              className="admin-user-dropdown-item"
              onClick={() => showUnavailableMessage("Hồ sơ cá nhân")}
            >
              <span className="admin-user-dropdown-icon">
                <UserRound size={13} aria-hidden="true" />
              </span>
              <span>Hồ sơ cá nhân &amp; Tài khoản</span>
            </button>
            <button
              type="button"
              className="admin-user-dropdown-item"
              onClick={() => showUnavailableMessage("Cài đặt Studio")}
            >
              <span className="admin-user-dropdown-icon">
                <Settings size={13} aria-hidden="true" />
              </span>
              <span>Cài đặt Studio</span>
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
                  <span>Chế độ tối (Dark Mode)</span>
                  <span className="admin-theme-status">
                    {darkMode ? "Đang bật" : "Đang tắt"}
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
              onClick={() => showUnavailableMessage("Đăng xuất")}
            >
              <span className="admin-user-dropdown-icon is-logout">
                <LogOut size={13} aria-hidden="true" />
              </span>
              <span>Đăng xuất</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
