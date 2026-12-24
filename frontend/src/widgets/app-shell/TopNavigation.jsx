import { useSelector } from "react-redux";
import { Link, useLocation, useParams } from "react-router-dom";
import { Plus } from "lucide-react";
import { selectStoryById } from "../../entities/story";
import { useChapterDownload } from "../../features/story-download";
import { readyChapters, useActiveStory } from "../../features/audio-player/model/useActiveStory";
import { toast } from "../../shared/ui";
import "./top-navigation.css";

export function TopNavigation() {
  const { pathname } = useLocation();
  const { storyId } = useParams();
  const routed = useSelector(selectStoryById(storyId));
  const active = useActiveStory();
  const story = routed ?? active;
  const ready = readyChapters(story);
  const { busy, download } = useChapterDownload(story?.id);

  const tail = pathname.startsWith("/admin")
    ? "Manage stories"
    : pathname.startsWith("/story")
      ? routed?.title ?? "Story"
      : "Stories";

  return (
    <header className="topbar">
      <nav className="crumbs" aria-label="Breadcrumb">
        <Link to="/library">Library</Link>
        <span aria-hidden="true">/</span>
        <b>{tail}</b>
      </nav>

      <div className="top-actions">
        <button type="button" className="icon-btn" aria-label="Notifications" title="Notifications">
          <svg
            width="18"
            height="18"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.7"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="M18 9a6 6 0 1 0-12 0c0 5-2 6-2 6h16s-2-1-2-6" />
            <path d="M10.5 20a1.8 1.8 0 0 0 3 0" />
          </svg>
        </button>

        <button
          type="button"
          className="btn btn-ghost"
          onClick={() => {
            if (busy) return;
            if (!ready.length) {
              toast.error("Nothing to download", "This story has no audio chapters yet.");
              return;
            }
            download(ready, (error) => toast.error("Download failed", error.message));
          }}
          title={story ? `Merge ${ready.length} chapter(s) of ${story.title}` : "Nothing to download"}
        >
          <svg
            width="18"
            height="18"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.7"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="M12 4v10" />
            <path d="M8 11l4 4 4-4" />
            <path d="M5 19h14" />
          </svg>
          Download audio
        </button>

        {/* On the admin page the hero already offers the same action */}
        {!pathname.startsWith("/admin") && (
          <Link to="/admin" className="btn btn-primary">
            <Plus size={18} strokeWidth={1.7} aria-hidden="true" />
            New story
          </Link>
        )}
      </div>
    </header>
  );
}
