import { useSelector } from "react-redux";
import { Link, useLocation, useParams } from "react-router-dom";
import { Bell, Download, Plus } from "lucide-react";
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
      : "Library";

  return (
    <header className="topbar">
      <nav className="crumbs" aria-label="Breadcrumb">
        <Link to="/library">Workspace</Link>
        <span aria-hidden="true">/</span>
        <b>{tail}</b>
      </nav>

      <div className="top-actions">
        <button type="button" className="icon-btn" aria-label="Notifications" title="Notifications">
          <Bell size={17} strokeWidth={1.7} aria-hidden="true" />
        </button>

        <button
          type="button"
          className="btn btn-ghost"
          onClick={() => download(ready, (error) => toast.error("Download failed", error.message))}
          disabled={!ready.length || busy}
          title={story ? `Merge ${ready.length} chapter(s) of ${story.title}` : "Nothing to download"}
        >
          <Download className="btn-ico" size={15} strokeWidth={1.8} aria-hidden="true" />
          {busy ? "Merging…" : `Download audio (${ready.length})`}
        </button>

        {/* On the admin page the hero already offers the same action */}
        {!pathname.startsWith("/admin") && (
          <Link to="/admin" className="btn btn-primary">
            <Plus size={15} strokeWidth={2} aria-hidden="true" />
            New story
          </Link>
        )}
      </div>
    </header>
  );
}
