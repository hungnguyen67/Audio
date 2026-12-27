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
  const { railOpen, openRail } = usePlayer();

  const tail = pathname.startsWith("/story") ? routed?.title ?? "Story" : "Stories";

  return (
    <header className="topbar">
      <nav className="crumbs" aria-label="Breadcrumb">
        <Link to="/library">Library</Link>
        <span aria-hidden="true">/</span>
        <b>{tail}</b>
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
