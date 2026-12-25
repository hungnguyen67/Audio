import { useSelector } from "react-redux";
import { Link, useLocation, useParams } from "react-router-dom";
import { Headphones, Plus } from "lucide-react";
import { selectStoryById } from "../../entities/story";
import { useNewStory } from "../../features/story-composer";
import { usePlayer } from "../../features/audio-player";
import "./top-navigation.css";

export function TopNavigation() {
  const { pathname } = useLocation();
  const { storyId } = useParams();
  const routed = useSelector(selectStoryById(storyId));
  const { openNewStory } = useNewStory();
  const { railOpen, openRail } = usePlayer();

  const tail = pathname.startsWith("/admin")
    ? "Manage stories"
    : pathname.startsWith("/story")
      ? routed?.title ?? "Story"
      : "Stories";

  // The player can be put away; while it is, the bar carries the way back to it
  const railHidden = !railOpen && !pathname.startsWith("/admin");

  return (
    <header className="topbar">
      <nav className="crumbs" aria-label="Breadcrumb">
        <Link to="/library">Library</Link>
        <span aria-hidden="true">/</span>
        <b>{tail}</b>
      </nav>

      <div className="top-actions">
        {railHidden && (
          <button
            type="button"
            className="btn btn-ghost"
            onClick={openRail}
            title="Show the player"
          >
            <Headphones size={18} strokeWidth={1.7} aria-hidden="true" />
            Player
          </button>
        )}

        {/* On the admin page the hero already offers the same action */}
        {!pathname.startsWith("/admin") && (
          <button type="button" className="btn btn-primary" onClick={openNewStory}>
            <Plus size={18} strokeWidth={1.7} aria-hidden="true" />
            New story
          </button>
        )}
      </div>
    </header>
  );
}
