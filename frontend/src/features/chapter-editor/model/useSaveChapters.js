import { useDispatch } from "react-redux";
import { toast } from "../../../shared/ui";
import { chaptersApi } from "../../../entities/chapter";
import { saveChapter, updateChapter } from "../../../entities/chapter";
import { createStory, fetchStories, updateStory } from "../../../entities/story";
import { EPISODE_TARGET_MINUTES } from "../../../shared/lib/textChapters";

const isDuplicateChapterNumber = (error) =>
  /duplicate entry .* for key ['`]?chapters\.unique_story_chapter/i.test(error?.message || "");
const isUnsupportedBulkEndpoint = (error) => error?.status === 404;

export function useSaveChapters(editor) {
  const dispatch = useDispatch();
  const { state, story, dispatch: editorDispatch } = editor;
  const { form, storyId, editing, pending } = state;

  /** Creates a new story or renames the existing one when needed; returns the story id. */
  const ensureStory = async (title) => {
    if (!storyId) {
      const created = await dispatch(createStory(title)).unwrap();
      editorDispatch({ type: "SET_STORY_ID", storyId: created.id });
      return created.id;
    }
    if (story && title !== story.title) {
      await dispatch(updateStory({ id: storyId, title })).unwrap();
    }
    return storyId;
  };

  const saveImported = async () => {
    const title = form.story.trim();
    if (!title) {
      return toast.error("Story title missing", "Fill in the story title before saving chapters.");
    }

    const isMergedEpisode = pending.mergedFrom > 0 && pending.chapters.length === 1;
    const items = pending.chapters.map((chapter) => ({
      number: chapter.chapterNumber,
      title: pending.fromTxt || pending.fromEpub || pending.fromUrl
        ? `Episode ${chapter.chapterNumber}`
        : isMergedEpisode
          ? chapter.title || `Chapter ${chapter.chapterNumber}`
          : `Chapter ${chapter.chapterNumber}`,
      content: pending.chapters.length === 1 && form.content.trim()
        ? form.content.trim()
        : chapter.content,
    }));
    const invalid = items.some(
      (item) =>
        !Number.isInteger(item.number) || item.number < 1 || !item.title.trim() || !item.content.trim(),
    );
    if (invalid) {
      return isMergedEpisode
        ? toast.error(
            "Episode data is invalid",
            "A merged episode is missing its chapter count or content.",
          )
        : toast.error(
            "Chapter data is invalid",
            "One or more pending chapters miss an episode number, a title or content.",
          );
    }

    const label =
      pending.fromTxt || pending.fromEpub || pending.fromUrl || pending.mergedFrom
        ? "episodes"
        : "chapters";
    const existing = new Set((story?.chapters || []).map((chapter) => chapter.number));
    const itemsToSave = items.filter((item) => !existing.has(item.number));
    let saved = 0;
    let skipped = items.length - itemsToSave.length;
    let remaining = items.length - skipped;
    const completedNumbers = new Set(existing);
    let bulkSupported = true;

    editorDispatch({ type: "SAVE_START" });
    editorDispatch({ type: "SET_STATUS", status: `Preparing to save ${label}...` });
    try {
      const id = await ensureStory(title);
      const batchSize = 100;
      for (let offset = 0; offset < itemsToSave.length; offset += batchSize) {
        const batch = itemsToSave.slice(offset, offset + batchSize);
        editorDispatch({
          type: "SET_STATUS",
          status: `Saving ${label} ${Math.min(offset + batch.length + skipped, items.length)}/${items.length}...`,
        });
        if (bulkSupported) {
          try {
            await chaptersApi.createMany(id, batch.map((item) => ({
              chapterNumber: item.number,
              title: item.title,
              content: item.content,
            })));
            saved += batch.length;
            remaining -= batch.length;
            batch.forEach((item) => completedNumbers.add(item.number));
          } catch (error) {
            if (!isUnsupportedBulkEndpoint(error)) throw error;
            bulkSupported = false;
          }
        }

        if (!bulkSupported) {
          for (const item of batch) {
            try {
              await dispatch(saveChapter({
                storyId: id,
                chapterNumber: item.number,
                title: item.title,
                content: item.content,
              })).unwrap();
              saved += 1;
            } catch (error) {
              if (!isDuplicateChapterNumber(error)) throw error;
              skipped += 1;
            }
            remaining -= 1;
            completedNumbers.add(item.number);
            editorDispatch({
              type: "SET_PENDING",
              pending: {
                ...pending,
                chapters: pending.chapters.filter(
                  (chapter) => !completedNumbers.has(chapter.chapterNumber),
                ),
              },
            });
          }
        } else {
          editorDispatch({
            type: "SET_PENDING",
            pending: {
              ...pending,
              chapters: pending.chapters.filter(
                (chapter) => !completedNumbers.has(chapter.chapterNumber),
              ),
            },
          });
        }
      }

      await dispatch(fetchStories());
      const skippedMessage = skipped ? ` Skipped ${skipped} duplicate-numbered ${label}.` : "";
      const mergedNote = pending.fromTxt || pending.fromEpub || pending.fromUrl
        ? ` (split by characters, about ${EPISODE_TARGET_MINUTES} minutes per episode)`
        : pending.mergedFrom
          ? ` (merged from ${pending.mergedFrom} source chapters)`
          : "";
      editorDispatch({
        type: "SAVE_SUCCESS",
        status: `Saved ${saved} ${label}.${skippedMessage}${mergedNote}`,
      });
      const successMessage = pending.fromTxt || pending.fromEpub || pending.fromUrl
        ? `${saved} episodes split by characters, about ${EPISODE_TARGET_MINUTES} minutes each.${skippedMessage}`
        : pending.mergedFrom
          ? `${saved} episodes merged from ${pending.mergedFrom} source chapters were added to the story.${skippedMessage}`
          : `${saved} chapters were added to the story.${skippedMessage}`;
      return toast.success(
        skipped ? `Saved, duplicate ${label} skipped` : "Saved",
        successMessage,
      );
    } catch (error) {
      editorDispatch({
        type: "SAVE_END",
        status: `Saved ${saved}, skipped ${skipped}; ${remaining} items left unprocessed. ${error.message}`,
      });
      return toast.error(`Could not save all ${label}`, error.message);
    }
  };

  const saveSingle = async () => {
    const title = form.story.trim();
    if (!title) return toast.error("Story title missing", "Please fill in the story title.");

    const renameOnly = !form.content.trim();
    if (renameOnly && !(storyId && story && title !== story.title && !editing)) {
      return toast.error("Chapter content missing", "Please fill in the chapter content.");
    }

    editorDispatch({ type: "SAVE_START" });
    editorDispatch({
      type: "SET_STATUS",
      status: renameOnly ? "Saving the story title..." : "Saving...",
    });
    try {
      const id = await ensureStory(title);
      if (renameOnly) {
        editorDispatch({ type: "SAVE_END", status: "Story title updated." });
        return toast.success("Story title updated", title);
      }

      if (editing) {
        await dispatch(
          updateChapter({
            id: editing.id,
            chapterNumber: editing.number,
            title: editing.title || `Chapter ${editing.number}`,
            content: form.content.trim(),
          }),
        ).unwrap();
      } else {
        const nextNumber = (story?.chapters || []).reduce((max, c) => Math.max(max, c.number), 0) + 1;
        await dispatch(
          saveChapter({
            storyId: id,
            chapterNumber: nextNumber,
            title: `Chapter ${nextNumber}`,
            content: form.content.trim(),
          }),
        ).unwrap();
      }
      await dispatch(fetchStories());
      editorDispatch({ type: "SAVE_SUCCESS", status: "Saved." });
      return toast.success(
        "Saved",
        editing ? "The chapter content was updated." : "The new chapter was added to the story.",
      );
    } catch (error) {
      editorDispatch({ type: "SAVE_END", status: error.message });
      return toast.error(renameOnly ? "Could not update the story title" : "Could not save", error.message);
    }
  };

  return () => (pending.chapters.length ? saveImported() : saveSingle());
}
