import { Navigate, Route, Routes } from "react-router-dom";
import { AppShell } from "../widgets/app-shell";
import { AdminStoriesPage } from "../pages/admin-stories";
import { LibraryPage } from "../pages/library";
import { StoryPage } from "../pages/story";
import { VideoLibraryPage } from "../pages/video-library";
import { TTSBlocklistPage } from "../pages/tts-blocklist";
import { PlayerProvider } from "../features/audio-player";

export function App() {
  return (
    <PlayerProvider>
      <Routes>
        <Route element={<AppShell />}>
          <Route index element={<Navigate to="/library" replace />} />
          <Route path="admin" element={<AdminStoriesPage />} />
          <Route path="library" element={<LibraryPage />} />
          <Route path="story/:storyId" element={<StoryPage />} />
          <Route path="videos" element={<VideoLibraryPage />} />
          <Route path="tts-blocklist" element={<TTSBlocklistPage />} />
          <Route path="douyin" element={<Navigate to="/videos" replace />} />
        </Route>
        <Route path="*" element={<Navigate to="/library" replace />} />
      </Routes>
    </PlayerProvider>
  );
}
