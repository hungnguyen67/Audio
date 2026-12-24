import { lazy, Suspense } from "react";
import { Navigate, Route, Routes } from "react-router-dom";
import { AppShell } from "../widgets/app-shell";
import { LibraryPage } from "../pages/library";
import { PlayerProvider } from "../features/audio-player";

// Library is the landing page so it loads right away; the other two pages sit in
// their own bundle and are fetched only when the user opens them.
const AdminStoriesPage = lazy(() =>
  import("../pages/admin-stories").then((module) => ({
    default: module.AdminStoriesPage,
  })),
);
const StoryPage = lazy(() =>
  import("../pages/story").then((module) => ({ default: module.StoryPage })),
);

function lazyPage(element) {
  return <Suspense>{element}</Suspense>;
}

export function App() {
  return (
    <PlayerProvider>
      <Routes>
        <Route element={<AppShell />}>
          <Route index element={<Navigate to="/library" replace />} />
          <Route path="admin" element={lazyPage(<AdminStoriesPage />)} />
          <Route path="library" element={<LibraryPage />} />
          <Route path="story/:storyId" element={lazyPage(<StoryPage />)} />
        </Route>
        <Route path="*" element={<Navigate to="/library" replace />} />
      </Routes>
    </PlayerProvider>
  );
}
