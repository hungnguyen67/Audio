import { useEffect, useRef, useState } from "react";
import {
  Bell,
  ChevronDown,
  LogOut,
  Moon,
  Settings,
  Sun,
  UserRound,
} from "lucide-react";
import { Outlet } from "react-router-dom";
import { useStoriesAutoRefresh } from "../entities/stories/useStoriesAutoRefresh";
import { STORAGE_KEYS, usePersistentState } from "../lib/storage";
import { toast } from "../components/Toast";
import { Sidebar } from "./Sidebar";

export function AppShell() {
  useStoriesAutoRefresh();
  const [collapsed, setCollapsed] = useState(
    () => window.matchMedia("(max-width: 860px)").matches,
  );
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const [darkMode, setDarkMode] = usePersistentState(
    STORAGE_KEYS.darkMode,
    true,
  );
  const userMenuRef = useRef(null);

  useEffect(() => {
    document.documentElement.classList.toggle("dark", darkMode);
  }, [darkMode]);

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

  function toggleDarkMode() {
    setDarkMode(!darkMode);
  }

  return (
    <>
      <div
        className={`admin-layout${collapsed ? " is-sidebar-collapsed" : ""}`}
      >
        <Sidebar />
        <div className="admin-main">
          <nav className="navbar">
            <div className="navbar-inner">
              <div className="admin-header-leading">
                <button
                  type="button"
                  className="admin-sidebar-toggle"
                  aria-label={
                    collapsed ? "Mở menu bên trái" : "Thu gọn menu bên trái"
                  }
                  aria-controls="admin-sidebar"
                  aria-expanded={!collapsed}
                  onClick={() => setCollapsed((value) => !value)}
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
                <button
                  type="button"
                  className="admin-notifications-button"
                  aria-label="Thông báo hệ thống"
                  onClick={() =>
                    toast.info("Thông báo", "Bạn chưa có thông báo mới.")
                  }
                >
                  <Bell size={20} strokeWidth={1.8} aria-hidden="true" />
                  <span
                    className="admin-notification-indicator"
                    aria-hidden="true"
                  />
                </button>
                <span className="admin-header-divider" aria-hidden="true" />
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
                        <span
                          className="admin-user-dropdown-avatar"
                          aria-hidden="true"
                        >
                          HN
                        </span>
                        <span className="admin-user-dropdown-identity">
                          <span className="admin-user-dropdown-name-row">
                            <strong>Hưng Nguyễn</strong>
                          </span>
                          <span className="admin-user-email">
                            hung.audio@gmail.com
                          </span>
                        </span>
                      </div>
                      <div className="admin-user-dropdown-actions">
                        <button
                          type="button"
                          className="admin-user-dropdown-item"
                          onClick={() =>
                            showUnavailableMessage("Hồ sơ cá nhân")
                          }
                        >
                          <span className="admin-user-dropdown-icon">
                            <UserRound size={13} aria-hidden="true" />
                          </span>
                          <span>Hồ sơ cá nhân &amp; Tài khoản</span>
                        </button>
                        <button
                          type="button"
                          className="admin-user-dropdown-item"
                          onClick={() =>
                            showUnavailableMessage("Cài đặt Studio")
                          }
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
                          onClick={toggleDarkMode}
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
              </div>
            </div>
          </nav>
          <main className="admin-content">
            <div className="container">
              <Outlet />
            </div>
          </main>
        </div>
      </div>
    </>
  );
}
