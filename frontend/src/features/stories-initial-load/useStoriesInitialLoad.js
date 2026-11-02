import { useEffect } from "react";
import { useDispatch } from "react-redux";
import { fetchStories } from "../../entities/story";
import { toast } from "../../shared/ui";

export function useStoriesInitialLoad() {
  const dispatch = useDispatch();

  useEffect(() => {
    dispatch(fetchStories())
      .then((action) => {
        if (fetchStories.rejected.match(action) && !action.meta.condition) {
          toast.error("Không thể tải thư viện", action.error.message, 5000);
        }
      });
  }, [dispatch]);
}
