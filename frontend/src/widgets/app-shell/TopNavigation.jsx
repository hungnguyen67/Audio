import { useSelector } from "react-redux";
import { useLocation, useParams } from "react-router-dom";
import { ListMusic } from "lucide-react";
import { selectStoryById } from "../../entities/story";
import { NotificationsButton } from "./NotificationsButton";
import { UserMenu } from "./UserMenu";
import "./top-navigation.css";

/** 56px stage bar: where you are, then the panel and account controls. */
export function TopNavigation({ queueOpen, onToggleQueue }) {
  const { pathname } = useLocation();
  const { storyId } = useParams();
  const story = useSelector(selectStoryById(storyId));
  const isAdmin = pathname.startsWith("/admin");

  return (
    <header className="topbar">
      <div className="crumbs">
        Library <span aria-hidden="true">/</span>{" "}
        <b>{isAdmin ? "Manage stories" : story?.title ?? "Now playing"}</b>
      </div>

      <div className="top-actions">
        <button
          type="button"
          className={`icon-btn${queueOpen ? " is-on" : ""}`}
          onClick={onToggleQueue}
          aria-pressed={queueOpen}
          aria-label="Chapters panel"
          title="Chapters (Q)"
        >
          <ListMusic size={16} strokeWidth={1.8} />
        </button>
        <NotificationsButton />
        <span className="top-divider" aria-hidden="true" />
        <UserMenu />
      </div>
    </header>
  );
}
