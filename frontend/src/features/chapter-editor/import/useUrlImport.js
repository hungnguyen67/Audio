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
const END_OF_STORY_MESSAGE = /^Đã hết chương tại chương \d+\.$/;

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
      !window.confirm("Lấy chương mới sẽ thay thế nội dung hoặc danh sách chương đang chờ. Tiếp tục?")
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
          message: `Đang lấy chương ${chapterNumber}... (đã lấy ${fetched.length})`,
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
      if (controller.signal.aborted) return fail("Đã dừng nhập chương.");
      const message = failure
        ? parsed.source.explainError?.(failure.message) ?? failure.message
        : "Không tìm thấy chương nào tại link này.";
      return fail(`Không thể lấy chương ${parsed.chapterNumber}: ${message}`);
    }

    let text;
    let episodes;
    try {
      text = fetched.map((chapter) => chapter.content).join("\n\n");
      const nextChapterNumber =
        Math.max(0, ...(story?.chapters || []).map((chapter) => chapter.number)) + 1;
      episodes = splitTextIntoEpisodes(text, undefined, nextChapterNumber);
    } catch (error) {
      return fail(`Không thể chia nội dung chương thành tập: ${error.message}`);
    }
    const characterCount = text.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n").trim().length;
    const stopMessage = controller.signal.aborted
      ? " Đã dừng nhập theo yêu cầu."
      : failure
      ? ` Dừng tại chương ${parsed.chapterNumber + fetched.length}: ${
          parsed.source.explainError?.(failure.message) ?? failure.message
        }`
      : reachedLimit
        ? ` Đã đạt giới hạn an toàn ${MAX_URL_IMPORT_CHAPTERS} chương.`
        : parsed.source.maxChapters && fetched.length === parsed.source.maxChapters
          ? " Nguồn này chỉ nhập chương theo link; không tự đoán link các chương tiếp theo."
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
      message: `Đã lấy ${fetched.length} chương (${characterCount.toLocaleString("vi-VN")} ký tự) và chia thành ${episodes.length} tập, khoảng ${EPISODE_TARGET_MINUTES} phút/tập (ước tính ${ESTIMATED_CHARACTERS_PER_MINUTE} ký tự/phút).${stopMessage} Kiểm tra rồi bấm Lưu.`,
    });
    return undefined;
  };

  return {
    importFromUrl,
    cancel: () => controllerRef.current?.abort(),
  };
}
