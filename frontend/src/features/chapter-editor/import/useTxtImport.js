import {
  EPISODE_TARGET_MINUTES,
  ESTIMATED_CHARACTERS_PER_MINUTE,
  splitTextIntoEpisodes,
} from "../../../shared/lib/textChapters";
import { useEditorContext } from "../model/EditorContext";

export function useTxtImport() {
  const { state, dispatch, story } = useEditorContext();

  return async ({ file }) => {
    const fail = (message) => dispatch({ type: "IMPORT_FINISH", message });
    const hasWork = state.form.content.trim() || state.pending.chapters.length;
    if (
      hasWork &&
      !window.confirm("Importing a TXT file replaces the content or chapter list in progress. Continue?")
    ) {
      return undefined;
    }

    dispatch({ type: "IMPORT_START" });
    dispatch({ type: "IMPORT_MESSAGE", message: `Reading ${file.name}...` });
    try {
      const text = await file.text();
      const nextChapterNumber =
        Math.max(0, ...(story?.chapters || []).map((chapter) => chapter.number)) + 1;
      const episodes = splitTextIntoEpisodes(
        text,
        undefined,
        nextChapterNumber,
      );
      const characterCount = text.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n").trim().length;
      if (!episodes.length) return fail("The TXT file has no content.");

      dispatch({
        type: "IMPORT_FINISH",
        pending: { chapters: episodes, mergedFrom: 0, fromTxt: true },
        patch: {
          story: state.form.story.trim() ? state.form.story : file.name.replace(/\.txt$/i, ""),
          content: "",
        },
        message: `Read ${characterCount.toLocaleString("en-US")} characters and split them into ${episodes.length} episodes of about ${EPISODE_TARGET_MINUTES} minutes each (about ${ESTIMATED_CHARACTERS_PER_MINUTE} characters per minute). Review, then press Save.`,
      });
    } catch (error) {
      fail(`Could not read the TXT file: ${error.message}`);
    }
    return undefined;
  };
}
