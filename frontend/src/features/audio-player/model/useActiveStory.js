import { useParams } from "react-router-dom";
import { useSelector } from "react-redux";
import { selectStoryById } from "../../../entities/story";
import { usePlayer } from "./usePlayer";

/**
 * The story the rail and the topbar act on: whatever is really playing wins, then the story the URL
 * points at, then the chapter the app remembered from the last session. A remembered chapter that
 * was never loaded this session does not hijack a story page the listener opened on purpose.
 */
export function useActiveStory() {
  const { current, loaded, isPlaying } = usePlayer();
  const { storyId } = useParams();
  const playing = useSelector(selectStoryById(current?.storyId));
  const routed = useSelector(selectStoryById(storyId));
  const live = loaded || isPlaying ? playing : null;
  return live ?? routed ?? playing ?? null;
}
