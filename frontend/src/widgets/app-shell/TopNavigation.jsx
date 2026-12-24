import { useSelector } from "react-redux";
import { Link, useLocation, useParams } from "react-router-dom";
import { Bell, Plus } from "lucide-react";
import { selectStoryById } from "../../entities/story";
import "./top-navigation.css";

export function TopNavigation() {
  const { pathname } = useLocation();
  const { storyId } = useParams();
  const routed = useSelector(selectStoryById(storyId));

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
          <Bell size={18} strokeWidth={1.7} aria-hidden="true" />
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
