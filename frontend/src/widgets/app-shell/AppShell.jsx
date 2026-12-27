import { useEffect } from "react";
import { useRouter } from "../../app/router";
import { usePlayer } from "../../features/audio-player";
import { NewStoryProvider } from "../../features/story-composer";
import { useStoriesInitialLoad } from "../../features/stories-initial-load";
import { PlayerRail } from "../player-rail";
import { Sidebar } from "./Sidebar";
import { TopNavigation } from "./TopNavigation";
import "./app-shell.css";

export function AppShell() {
  const { audio, railOpen, openRail } = usePlayer();
  const { view: View } = useRouter();


  // One fetch for every route: the sidebar count, the rail and the pages share it
  useStoriesInitialLoad();

  // Space toggles playback, unless the user is typing or already on a control
  useEffect(() => {
    const onKeyDown = (event) => {
      if (event.code !== "Space" || event.repeat) return;
      const tag = event.target?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "BUTTON" || tag === "A") return;
      if (event.target?.isContentEditable) return;
      event.preventDefault();
      if (audio.paused) {
        openRail(); // sound with no visible player is a trap
        audio.play().catch(() => {});
      } else audio.pause();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [audio, openRail]);

  // The rail stays while it is open; putting it away hands the width back to the page
  const showRail = railOpen;

  return (
    <NewStoryProvider>
      <div className={`app${showRail ? "" : " is-plain"}`}>
        <Sidebar />
        <div className="app-main">
          <TopNavigation />
          <div className="app-body">
            <main className="content">
              <View />
            </main>
            {showRail && <PlayerRail />}
          </div>
        </div>
      </div>
    </NewStoryProvider>
  );
}
