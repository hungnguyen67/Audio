import { lazy, Suspense } from "react";
import { Navigate, Route, Routes } from "react-router-dom";
import { AppShell } from "../widgets/app-shell";
import { LibraryPage } from "../pages/library";
import { PlayerProvider } from "../features/audio-player";

// Thư viện là trang mở đầu nên nạp ngay; hai trang còn lại nằm trong bundle riêng,
// chỉ tải khi người dùng mở tới.
const AdminStoriesPage = lazy(() =>
  import("../pages/admin-stories").then((module) => ({
    default: module.AdminStoriesPage,
  })),
);
const StoryPage = lazy(() =>
  import("../pages/story").then((module) => ({ default: module.StoryPage })),
);

function PageFallback() {
  return (
    <div className="story-status-screen" role="status" aria-live="polite">
      Đang tải...
    </div>
  );
}

function lazyPage(element) {
  return <Suspense fallback={<PageFallback />}>{element}</Suspense>;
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
