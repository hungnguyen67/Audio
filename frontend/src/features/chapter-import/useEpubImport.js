import { chaptersApi } from "../../api/chapters";
import { useEditorContext } from "../chapter-editor/EditorContext";

export function useEpubImport() {
  const { state, dispatch } = useEditorContext();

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
      const chapters = result.chapters.map((chapter, index) => ({
        ...chapter,
        chapterNumber: index + 1,
        title: chapter.title?.trim() || `Chương ${index + 1}`,
      }));
      dispatch({
        type: "IMPORT_FINISH",
        pending: { chapters, mergedFrom: 0, fromEpub: true },
        patch: {
          story:
            !state.storyId && !state.form.story.trim()
              ? result.storyTitle?.trim() || file.name.replace(/\.epub$/i, "")
              : state.form.story,
          content: "",
        },
        message: `Đã đọc ${chapters.length} chương từ EPUB theo thứ tự mục lục. Kiểm tra rồi bấm Lưu.`,
      });
    } catch (error) {
      fail(`Không thể đọc tệp EPUB: ${error.message}`);
    }
    return undefined;
  };
}
