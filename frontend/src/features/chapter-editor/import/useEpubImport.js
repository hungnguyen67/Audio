import { chaptersApi } from "../../../entities/chapter";
import { useEditorContext } from "../model/EditorContext";
import {
  EPISODE_TARGET_MINUTES,
  ESTIMATED_CHARACTERS_PER_MINUTE,
  splitTextIntoEpisodes,
} from "../../../shared/lib/textChapters";

export function useEpubImport() {
  const { state, dispatch, story } = useEditorContext();

  return async ({ file }) => {
    const fail = (message) => dispatch({ type: "IMPORT_FINISH", message });
    const hasWork = state.form.content.trim() || state.pending.chapters.length;
    if (
      hasWork &&
      !window.confirm("Importing an EPUB replaces the content or chapter list in progress. Continue?")
    ) {
      return undefined;
    }

    dispatch({ type: "IMPORT_START" });
    dispatch({ type: "IMPORT_MESSAGE", message: `Reading ${file.name}...` });
    try {
      const result = await chaptersApi.importEpub(file);
      if (!Array.isArray(result.chapters) || !result.chapters.length) {
        throw new Error("The EPUB has no chapters to import.");
      }
      const sourceChapters = result.chapters.map((chapter) => chapter.content).filter(Boolean);
      const text = sourceChapters.join("\n\n");
      const nextChapterNumber =
        Math.max(0, ...(story?.chapters || []).map((chapter) => chapter.number)) + 1;
      const episodes = splitTextIntoEpisodes(
        text,
        undefined,
        nextChapterNumber,
      );
      if (!episodes.length) throw new Error("The EPUB has no content to split into episodes.");
      const characterCount = text.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n").trim().length;
      dispatch({
        type: "IMPORT_FINISH",
        pending: { chapters: episodes, mergedFrom: 0, fromEpub: true },
        patch: {
          story:
            !state.storyId && !state.form.story.trim()
              ? result.storyTitle?.trim() || file.name.replace(/\.epub$/i, "")
              : state.form.story,
          content: "",
        },
        message: `Read ${sourceChapters.length} chapters from the EPUB (${characterCount.toLocaleString("en-US")} characters) and split them into ${episodes.length} episodes of about ${EPISODE_TARGET_MINUTES} minutes each (about ${ESTIMATED_CHARACTERS_PER_MINUTE} characters per minute). Review, then press Save.`,
      });
    } catch (error) {
      fail(`Could not read the EPUB file: ${error.message}`);
    }
    return undefined;
  };
}
