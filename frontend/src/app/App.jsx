import { lazy, Suspense } from "react";
import { Navigate, Route, Routes } from "react-router-dom";
import { AppShell } from "../widgets/app-shell";
import { PlayerPage } from "../pages/player";
import { PlayerProvider } from "../features/audio-player";

// The player is the landing view; the table is fetched only when opened.
const AdminStoriesPage = lazy(() =>
  import("../pages/admin-stories").then((module) => ({
    default: module.AdminStoriesPage,
  })),
);

export function App() {
  return (
    <PlayerProvider>
      <Routes>
        <Route element={<AppShell />}>
          <Route index element={<Navigate to="/library" replace />} />
          <Route path="library" element={<PlayerPage />} />
          <Route path="story/:storyId" element={<PlayerPage />} />
          <Route
            path="admin"
            element={
              <Suspense>
                <AdminStoriesPage />
              </Suspense>
            }
          />
        </Route>
        <Route path="*" element={<Navigate to="/library" replace />} />
      </Routes>
    </PlayerProvider>
  );
}
