import { useRef } from "react";
import { chaptersApi } from "../../../entities/chapter";
import { useEditorContext } from "../model/EditorContext";
import {
  EPISODE_TARGET_MINUTES,
  ESTIMATED_CHARACTERS_PER_MINUTE,
  splitTextIntoEpisodes,
} from "../../../shared/lib/textChapters";
import { parseSourceUrl } from "./sources";

const MAX_URL_IMPORT_CHAPTERS = 1000;
const END_OF_STORY_MESSAGE = /^Reached the end at chapter \d+\.$/;

export function useUrlImport() {
  const { state, dispatch, story } = useEditorContext();
  const controllerRef = useRef(null);

  const importFromUrl = async ({ url }) => {
    if (controllerRef.current) return;
    const fail = (message) => dispatch({ type: "IMPORT_FINISH", message });

    const parsed = parseSourceUrl(url);
    if (!parsed.ok) return fail(parsed.error);

    const hasWork = state.form.content.trim() || state.pending.chapters.length;
    if (
      hasWork &&
      !window.confirm("Fetching new chapters replaces the content or chapter list in progress. Continue?")
    ) {
      return undefined;
    }

    dispatch({ type: "IMPORT_START" });
    const controller = new AbortController();
    controllerRef.current = controller;
    const fetched = [];
    let failure = null;
    let reachedEnd = false;
    let reachedLimit = false;
    const chapterLimit = parsed.source.maxChapters ?? MAX_URL_IMPORT_CHAPTERS;
    try {
      for (let offset = 0; offset < chapterLimit; offset += 1) {
        const chapterNumber = parsed.chapterNumber + offset;
        dispatch({
          type: "IMPORT_MESSAGE",
          message: `Fetching chapter ${chapterNumber}... (${fetched.length} fetched)`,
        });
        try {
          fetched.push(
            await chaptersApi.importFromUrl(parsed.urlForChapter(chapterNumber), {
              signal: controller.signal,
            }),
          );
        } catch (error) {
          if (controller.signal.aborted) {
            failure = null;
            break;
          }
          if (END_OF_STORY_MESSAGE.test(error.message)) {
            reachedEnd = true;
          } else {
            failure = error;
          }
          break;
        }
      }
      reachedLimit =
        !parsed.source.maxChapters &&
        !reachedEnd &&
        !failure &&
        fetched.length === MAX_URL_IMPORT_CHAPTERS;
    } finally {
      if (controllerRef.current === controller) controllerRef.current = null;
    }

    if (!fetched.length) {
      if (controller.signal.aborted) return fail("Chapter import stopped.");
      const message = failure
        ? parsed.source.explainError?.(failure.message) ?? failure.message
        : "No chapters were found at this link.";
      return fail(`Could not fetch chapter ${parsed.chapterNumber}: ${message}`);
    }

    let text;
    let episodes;
    try {
      text = fetched.map((chapter) => chapter.content).join("\n\n");
      const nextChapterNumber =
        Math.max(0, ...(story?.chapters || []).map((chapter) => chapter.number)) + 1;
      episodes = splitTextIntoEpisodes(text, undefined, nextChapterNumber);
    } catch (error) {
      return fail(`Could not split the chapter content into episodes: ${error.message}`);
    }
    const characterCount = text.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n").trim().length;
    const stopMessage = controller.signal.aborted
      ? " Import stopped on request."
      : failure
      ? ` Stopped at chapter ${parsed.chapterNumber + fetched.length}: ${
          parsed.source.explainError?.(failure.message) ?? failure.message
        }`
      : reachedLimit
        ? ` Reached the safe limit of ${MAX_URL_IMPORT_CHAPTERS} chapters.`
        : parsed.source.maxChapters && fetched.length === parsed.source.maxChapters
          ? " This source only imports the linked chapter; the next links are not guessed."
        : "";

    dispatch({
      type: "IMPORT_FINISH",
      pending: { chapters: episodes, mergedFrom: 0, fromUrl: true },
      patch: {
        ...(!state.storyId && !state.form.story.trim() && fetched[0].storyTitle
          ? { story: fetched[0].storyTitle }
          : {}),
        content: "",
      },
      message: `Fetched ${fetched.length} chapters (${characterCount.toLocaleString("en-US")} characters) and split them into ${episodes.length} episodes of about ${EPISODE_TARGET_MINUTES} minutes each (about ${ESTIMATED_CHARACTERS_PER_MINUTE} characters per minute).${stopMessage} Review, then press Save.`,
    });
    return undefined;
  };

  return {
    importFromUrl,
    cancel: () => controllerRef.current?.abort(),
  };
}
