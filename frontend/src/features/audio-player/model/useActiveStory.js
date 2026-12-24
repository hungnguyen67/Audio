import { useSelector } from "react-redux";
import { selectStories, selectStoryById } from "../../../entities/story";
import { usePlayer } from "./usePlayer";

/**
 * The story the rail and the topbar act on: whatever is playing wins, then the
 * story in the URL, then the newest one in the library.
 */
export function useActiveStory() {
  const { current } = usePlayer();
  const stories = useSelector(selectStories);
  const playing = useSelector(selectStoryById(current?.storyId));
  return playing ?? stories[0] ?? null;
}

export function readyChapters(story) {
  return (story?.chapters ?? []).filter((chapter) => chapter.audioUrl || chapter.audioCount);
}
