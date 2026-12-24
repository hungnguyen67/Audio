import { lazy, Suspense } from "react";
import { Navigate, Route, Routes } from "react-router-dom";
import { AppShell } from "../widgets/app-shell";
import { LibraryPage } from "../pages/library";
import { StoryPage } from "../pages/story";
import { PlayerProvider } from "../features/audio-player";

// The library is the landing view; the table is fetched only when opened.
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
          <Route path="library" element={<LibraryPage />} />
          <Route path="story/:storyId" element={<StoryPage />} />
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
