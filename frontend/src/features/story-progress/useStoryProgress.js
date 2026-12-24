import { useEffect, useState } from "react";
import { progressApi } from "../../entities/playback";

/** Latest listened chapter of the story (fetched from the server once per visit). */
export function useStoryProgress(storyId) {
  const [chapterNumber, setChapterNumber] = useState(null);
  useEffect(() => {
    setChapterNumber(null);
    if (!storyId) return undefined;
    let active = true;
    progressApi
      .getStoryProgress(storyId)
      .then((progress) => {
        if (active && progress.chapterNumber) setChapterNumber(progress.chapterNumber);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [storyId]);
  return chapterNumber;
}
