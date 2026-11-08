const CHAPTER_PATH = /^\/[^/]+\/chuong-(\d+)(?:-[^/]*)?(?:\.html)?$/i;

export const metruyenchuVn = {
  id: "metruyenchu-vn",
  matches: (url) =>
    ["metruyenchu.com.vn", "www.metruyenchu.com.vn"].includes(url.hostname) &&
    CHAPTER_PATH.test(url.pathname),
  maxChapters: 1,
  buildUrl(url) {
    return url.toString();
  },
};
