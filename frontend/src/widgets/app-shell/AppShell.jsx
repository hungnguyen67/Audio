import { useEffect, useState } from "react";
import { Outlet, useLocation, useParams } from "react-router-dom";
import { useSelector } from "react-redux";
import { useStoriesInitialLoad } from "../../features/stories-initial-load";
import { selectStories } from "../../entities/story";
import { usePlayer } from "../../features/audio-player";
import { Rail } from "./Rail";
import { LibraryPanel } from "./LibraryPanel";
import { QueuePanel } from "./QueuePanel";
import { TopNavigation } from "./TopNavigation";
import "./app-shell.css";
import "../../shared/ui/PageLayout/page-layout.css";

export function AppShell() {
  useStoriesInitialLoad();
  const { pathname } = useLocation();
  const { storyId } = useParams();
  const stories = useSelector(selectStories);
  const { current, chapter, audio, play } = usePlayer();
  const [queueOpen, setQueueOpen] = useState(false);

  // The chapters panel follows the story you are looking at: the routed one,
  // else the one in the player, else the first in the library.
  const activeStoryId = storyId ?? current?.storyId ?? stories[0]?.id;
  const toggleQueue = () => setQueueOpen((open) => !open);

  useEffect(() => {
    const togglePlayback = () => {
      if (audio.getAttribute("src")) {
        if (audio.paused) audio.play().catch(() => {});
        else audio.pause();
        return;
      }
      const story = stories.find((item) => item.id === activeStoryId);
      const target =
        (current?.storyId === story?.id ? chapter : null) ??
        story?.chapters.find((item) => item.audioUrl) ??
        story?.chapters[0];
      if (story && target) play(story.id, target);
    };

    const onKey = (event) => {
      const tag = document.activeElement?.tagName;
      const typing = tag === "INPUT" || tag === "TEXTAREA" || document.activeElement?.isContentEditable;
      if (typing) return;

      if (event.key === "q" || event.key === "Q") {
        setQueueOpen((open) => !open);
        return;
      }

      // Space belongs to whatever is focused: buttons and the seek slider handle it
      if (event.key !== " " || tag === "BUTTON" || tag === "A") return;
      if (document.activeElement?.classList.contains("wave-bars")) return;
      event.preventDefault();
      togglePlayback();
    };

    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [audio, play, stories, activeStoryId, current, chapter]);

  // Leaving the player for the admin table closes the panel it cannot use
  useEffect(() => {
    if (pathname.startsWith("/admin")) setQueueOpen(false);
  }, [pathname]);

  const showQueue = queueOpen && Boolean(activeStoryId) && !pathname.startsWith("/admin");

  return (
    <div className={`app-shell${showQueue ? " is-queue" : ""}`}>
      <Rail queueOpen={queueOpen} onToggleQueue={toggleQueue} />
      <LibraryPanel />

      <main className="stage">
        <TopNavigation queueOpen={queueOpen} onToggleQueue={toggleQueue} />
        <div className={`stage-body${pathname.startsWith("/admin") ? " stage-body--page" : ""}`}>
          <Outlet />
        </div>
      </main>

      {showQueue && <QueuePanel storyId={activeStoryId} onClose={() => setQueueOpen(false)} />}
    </div>
  );
}
