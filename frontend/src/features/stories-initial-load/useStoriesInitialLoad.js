import { useEffect } from "react";
import { useStories } from "../../entities/story";
import { toast } from "../../shared/ui";

export function useStoriesInitialLoad() {
  const { refresh } = useStories();

  useEffect(() => {
    refresh().catch((error) => toast.error("Could not load the library", error.message, 5000));
  }, [refresh]);
}