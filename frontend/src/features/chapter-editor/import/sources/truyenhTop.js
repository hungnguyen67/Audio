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
      return "Truyenh.top is blocking requests from the server (HTTP 403). Open the chapter in a browser and paste the content into the form.";
    }
    return message;
  },
};
