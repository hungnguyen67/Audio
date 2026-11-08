const CHAPTER_PATH = /^\/[^/]+\/chuong-(\d+)(?:-[^/]*)?\.html$/i;

export const truyenhTop = {
  id: "truyenh-top",
  matches: (url) =>
    ["truyenh.top", "www.truyenh.top"].includes(url.hostname) &&
    CHAPTER_PATH.test(url.pathname),
  maxChapters: 1,
  buildUrl(url) {
    return url.toString();
  },
  explainError(message) {
    if (message.includes("HTTP 403")) {
      return "Truyenh.top đang chặn yêu cầu từ máy chủ (HTTP 403). Hãy mở chương trên trình duyệt rồi dán nội dung vào form.";
    }
    return message;
  },
};
