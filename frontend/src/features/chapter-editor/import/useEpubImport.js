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
      !window.confirm("Nhập tệp EPUB sẽ thay thế nội dung hoặc danh sách chương đang chờ. Tiếp tục?")
    ) {
      return undefined;
    }

    dispatch({ type: "IMPORT_START" });
    dispatch({ type: "IMPORT_MESSAGE", message: `Đang đọc ${file.name}...` });
    try {
      const result = await chaptersApi.importEpub(file);
      if (!Array.isArray(result.chapters) || !result.chapters.length) {
        throw new Error("EPUB không có chương để nhập.");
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
      if (!episodes.length) throw new Error("EPUB không có nội dung để chia tập.");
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
        message: `Đã đọc ${sourceChapters.length} chương từ EPUB (${characterCount.toLocaleString("vi-VN")} ký tự) và chia thành ${episodes.length} tập, khoảng ${EPISODE_TARGET_MINUTES} phút/tập (ước tính ${ESTIMATED_CHARACTERS_PER_MINUTE} ký tự/phút). Kiểm tra rồi bấm Lưu.`,
      });
    } catch (error) {
      fail(`Không thể đọc tệp EPUB: ${error.message}`);
    }
    return undefined;
  };
}
