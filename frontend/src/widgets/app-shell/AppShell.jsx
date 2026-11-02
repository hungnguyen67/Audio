import { useEffect, useState } from "react";
import { Outlet } from "react-router-dom";
import { useStoriesAutoRefresh } from "../../features/stories-auto-refresh";
import { STORAGE_KEYS, usePersistentState } from "../../shared/lib/storage";
import { Sidebar } from "./Sidebar";
import { TopNavigation } from "./TopNavigation";
import "./app-shell.css";
import "../../shared/ui/PageLayout/page-layout.css";

export function AppShell() {
  useStoriesAutoRefresh();
  const [collapsed, setCollapsed] = useState(
    () => window.matchMedia("(max-width: 860px)").matches,
  );
  const [darkMode, setDarkMode] = usePersistentState(
    STORAGE_KEYS.darkMode,
    true,
  );

  useEffect(() => {
    document.documentElement.classList.toggle("dark", darkMode);
  }, [darkMode]);

  return (
    <div className={`admin-layout${collapsed ? " is-sidebar-collapsed" : ""}`}>
      <Sidebar />
      <div className="admin-main">
        <TopNavigation
          collapsed={collapsed}
          onToggleSidebar={() => setCollapsed((value) => !value)}
          darkMode={darkMode}
          onToggleDarkMode={() => setDarkMode(!darkMode)}
        />
        <main className="admin-content">
          <div className="container">
            <Outlet />
          </div>
        </main>
      </div>
    </div>
  );
}
