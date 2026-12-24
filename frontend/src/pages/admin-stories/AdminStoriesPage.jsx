import { useState } from "react";
import { useDispatch, useSelector } from "react-redux";
import { ConfirmDialog, PageHero, toast } from "../../shared/ui";
import { deleteStory, fetchStories, selectStories } from "../../entities/story";
import {
  ChapterEditorModal,
  useChapterEditor,
} from "../../features/chapter-editor";
import { StoriesTable } from "../../widgets/stories-table";
import { coverStyle } from "../../shared/lib/storyCover";
import { useStoryPhotos } from "../../shared/lib/storyPhoto";
import { slugOf } from "../../shared/lib/slug";
import "./admin-stories.css";
import "../../shared/ui/Button/button.css";

export function AdminStoriesPage() {
  const dispatch = useDispatch();
  const stories = useSelector(selectStories);
  const photos = useStoryPhotos();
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
              className="btn btn-dark"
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
          eyebrow="Delete"
          title="Delete this story?"
          subject={{
            name: storyToDelete.title,
            slug: slugOf(storyToDelete),
            meta: `${storyToDelete.chapters.length} ${
              storyToDelete.chapters.length === 1 ? "chapter" : "chapters"
            }`,
            style: coverStyle(stories.findIndex((item) => item.id === storyToDelete.id)),
            photo: photos[storyToDelete.id],
          }}
          description="Every chapter and its rendered audio leaves the library with it."
          note="This cannot be undone"
          confirmLabel="Delete story"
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
