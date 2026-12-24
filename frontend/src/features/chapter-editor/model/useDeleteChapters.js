import { useState } from "react";
import { useDispatch } from "react-redux";
import { deleteChapter } from "../../../entities/chapter";
import { fetchStories } from "../../../entities/story";
import { toast } from "../../../shared/ui";

export function useDeleteChapters({ state, story, editorDispatch }) {
  const dispatch = useDispatch();
  const [deleting, setDeleting] = useState(false);

  const deleteSelected = async (targets) => {
    if (!targets.length || deleting) return;
    setDeleting(true);
    const deletedIds = [];
    const failures = [];

    try {
      for (const chapter of targets) {
        try {
          await dispatch(deleteChapter(chapter.id)).unwrap();
          deletedIds.push(chapter.id);
        } catch (error) {
          failures.push({ chapter, error });
        }
      }

      editorDispatch({
        type: "SET_CHECKED_IDS",
        ids: failures.map(({ chapter }) => chapter.id),
      });
      if (state.editing && deletedIds.includes(state.editing.id)) {
        editorDispatch({ type: "EDIT_DELETED" });
      }
      await dispatch(fetchStories()).unwrap();

      if (failures.length) {
        const [first] = failures;
        toast.error(
          `Deleted ${deletedIds.length}/${targets.length} chapters`,
          `Could not delete chapter ${first.chapter.number}: ${first.error.message}`,
        );
      } else {
        toast.success(
          "Bulk delete finished",
          `${deletedIds.length} chapters were removed from "${story.title}".`,
        );
      }
    } catch (error) {
      toast.error(
        `Deleted ${deletedIds.length}/${targets.length} chapters`,
        `Could not refresh the chapter list: ${error.message}`,
      );
    } finally {
      setDeleting(false);
    }
  };

  return { deleting, deleteSelected };
}
