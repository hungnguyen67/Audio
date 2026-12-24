import { useParams } from "react-router-dom";
import { useSelector } from "react-redux";
import { selectStoryById } from "../../../entities/story";
import { usePlayer } from "./usePlayer";

/**
 * The story the rail and the topbar act on: whatever is playing wins, then the
 * story the URL points at. Nothing playing and nothing routed means nothing is
 * selected, so the rail shows its empty state instead of guessing a story.
 */
export function useActiveStory() {
  const { current } = usePlayer();
  const { storyId } = useParams();
  const playing = useSelector(selectStoryById(current?.storyId));
  const routed = useSelector(selectStoryById(storyId));
  return playing ?? routed ?? null;
}

export function readyChapters(story) {
  return (story?.chapters ?? []).filter((chapter) => chapter.audioUrl || chapter.audioCount);
}
