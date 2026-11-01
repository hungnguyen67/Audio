import { chaptersApi } from "../../api/chapters";
import { useEditorContext } from "../chapter-editor/EditorContext";
import {
  EPISODE_TARGET_MINUTES,
  ESTIMATED_CHARACTERS_PER_MINUTE,
  splitTextIntoEpisodes,
} from "../../lib/textChapters";
import { parseSourceUrl } from "./sources";

const MAX_URL_IMPORT_CHAPTERS = 1000;
const END_OF_STORY_MESSAGE = /^Đã hết chương tại chương \d+\.$/;

export function useUrlImport() {
  const { state, dispatch } = useEditorContext();

  return async ({ url }) => {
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
    const fetched = [];
    let failure = null;
    let reachedEnd = false;
    let reachedLimit = false;
    try {
      for (let offset = 0; offset < MAX_URL_IMPORT_CHAPTERS; offset += 1) {
        const chapterNumber = parsed.chapterNumber + offset;
        dispatch({
          type: "IMPORT_MESSAGE",
          message: `Đang lấy chương ${chapterNumber}... (đã lấy ${fetched.length})`,
        });
        try {
          fetched.push(await chaptersApi.importFromUrl(parsed.urlForChapter(chapterNumber)));
        } catch (error) {
          if (END_OF_STORY_MESSAGE.test(error.message)) {
            reachedEnd = true;
          } else {
            failure = error;
          }
          break;
        }
      }
      reachedLimit = !reachedEnd && !failure && fetched.length === MAX_URL_IMPORT_CHAPTERS;
    } catch (error) {
      failure = error;
    }

    if (!fetched.length) {
      const message = failure
        ? parsed.source.explainError?.(failure.message) ?? failure.message
        : "Không tìm thấy chương nào tại link này.";
      return fail(`Không thể lấy chương ${parsed.chapterNumber}: ${message}`);
    }

    let text;
    let episodes;
    try {
      text = fetched.map((chapter) => chapter.content).join("\n\n");
      episodes = splitTextIntoEpisodes(text);
    } catch (error) {
      return fail(`Không thể chia nội dung chương thành tập: ${error.message}`);
    }
    const characterCount = text.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n").trim().length;
    const stopMessage = failure
      ? ` Dừng tại chương ${parsed.chapterNumber + fetched.length}: ${
          parsed.source.explainError?.(failure.message) ?? failure.message
        }`
      : reachedLimit
        ? ` Đã đạt giới hạn an toàn ${MAX_URL_IMPORT_CHAPTERS} chương.`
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
}
