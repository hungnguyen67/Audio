import { AppShell } from "../widgets/app-shell";
import { LibraryPage } from "../pages/library";
import { StoryPage } from "../pages/story";
import { PlayerProvider } from "../features/audio-player";
import { RouterProvider } from "./router";

const ROUTES = [
  { path: "/library", view: LibraryPage },
  { path: "/story/:storyId", view: StoryPage },
];

export function App() {
  return (
    <RouterProvider routes={ROUTES}>
      <PlayerProvider>
        <AppShell />
      </PlayerProvider>
    </RouterProvider>
  );
}
