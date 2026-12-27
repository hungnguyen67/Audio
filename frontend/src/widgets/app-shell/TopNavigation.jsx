import { Headphones, Plus } from "../../shared/ui/icons";
import { Link, useParams, useRouter } from "../../app/router";
import { useStory } from "../../entities/story";
import { useNewStory } from "../../features/story-composer";
import { usePlayer } from "../../features/audio-player";
import "./top-navigation.css";

export function TopNavigation() {
  const { pathname } = useRouter();
  const { storyId } = useParams();
  const routed = useStory(storyId);
  const { openNewStory } = useNewStory();
  const { railOpen, openRail, current } = usePlayer();

  const onStory = pathname.startsWith("/story");
  const tail = onStory ? routed?.title ?? "Story" : "Stories";
  // The chapter on air is one layer below the story, so the trail shows how deep the open views go:
  // Library / Story / Episode 7 while it plays, back to Library / Story once it is closed.
  const liveChapter =
    onStory && current && routed
      ? (routed.chapters ?? []).find((chapter) => chapter.id === current.chapterId) ?? null
      : null;

  return (
    <header className="topbar">
      <nav className="crumbs" aria-label="Breadcrumb">
        <Link to="/library">Library</Link>
        <span aria-hidden="true">/</span>
        <b>{tail}</b>
        {liveChapter && (
          <>
            <span aria-hidden="true">/</span>
            <b className="crumb-deep" aria-current="true">
              {liveChapter.title}
            </b>
          </>
        )}
      </nav>

      <div className="top-actions">
        {/* The player can be put away; while it is, the bar carries the way back to it */}
        {!railOpen && (
          <button type="button" className="btn btn-ghost" onClick={openRail} title="Show the player">
            <Headphones strokeWidth={1.7} aria-hidden="true" />
            Player
          </button>
        )}

        <button type="button" className="btn btn-primary" onClick={openNewStory}>
          <Plus strokeWidth={1.7} aria-hidden="true" />
          New story
        </button>
      </div>
    </header>
  );
}
