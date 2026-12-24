import { useState } from "react";
import { useDispatch, useSelector } from "react-redux";
import { ConfirmDialog, PageHero, toast } from "../../shared/ui";
import { deleteStory, fetchStories, selectStories } from "../../entities/story";
import {
  ChapterEditorModal,
  useChapterEditor,
} from "../../features/chapter-editor";
import { StoriesTable } from "../../widgets/stories-table";
import "./admin-stories.css";
import "../../shared/ui/Button/button.css";

export function AdminStoriesPage() {
  const dispatch = useDispatch();
  const stories = useSelector(selectStories);
  const editor = useChapterEditor();
  const [page, setPage] = useState(1);
  const pageSize = 5;
  const [storyToDelete, setStoryToDelete] = useState(null);
  const [deleting, setDeleting] = useState(false);

  const confirmDelete = async () => {
    if (!storyToDelete || deleting) return;
    setDeleting(true);
    try {
      await dispatch(deleteStory(storyToDelete.id)).unwrap();
      await dispatch(fetchStories()).unwrap();
      toast.success(
        `Deleted the story "${storyToDelete.title}"`,
        `${storyToDelete.chapters.length} related chapters were removed.`,
      );
    } catch (error) {
      toast.error("Could not delete the story", error.message);
    } finally {
      setDeleting(false);
      setStoryToDelete(null);
    }
  };

  return (
    <>
      <div className="admin-stories-page">
        <PageHero
          title="Audio library"
          description={`${stories.length} ${stories.length === 1 ? "story" : "stories"} in the library. Open one to manage its chapters, or create a new story.`}
          actions={
            <button
              type="button"
              className="btn btn-outline"
              onClick={editor.actions.openNew}
            >
              New story
            </button>
          }
        />

        <StoriesTable
          stories={stories}
          page={page}
          pageSize={pageSize}
          onPageChange={setPage}
          onOpenStory={editor.actions.openStory}
          onDeleteStory={setStoryToDelete}
        />
      </div>

      <ChapterEditorModal editor={editor} />

      {storyToDelete && (
        <ConfirmDialog
          title="Delete this story?"
          description={`"${storyToDelete.title}" and all of its chapters will be deleted permanently. This cannot be undone.`}
          busy={deleting}
          onConfirm={confirmDelete}
          onCancel={() => {
            if (!deleting) setStoryToDelete(null);
          }}
        />
      )}
    </>
  );
}
