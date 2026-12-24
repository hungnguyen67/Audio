const MISSING_DATA = "No chapter data was found on the Truyen H page.";

export const truyenH = {
  id: "truyen-h",
  matches: (url) =>
    ["truyen-h.com", "www.truyen-h.com"].includes(url.hostname) &&
    url.pathname === "/reader" &&
    /^[A-Za-z0-9_-]{1,200}$/.test(url.searchParams.get("story") || "") &&
    /^\d+$/.test(url.searchParams.get("chapter") || ""),
  buildUrl(url, chapterNumber) {
    const next = new URL(url);
    next.searchParams.set("chapter", String(chapterNumber));
    return next.toString();
  },
  explainError(message) {
    return message === MISSING_DATA
      ? "Truyen H returned no chapter content; the source is asking for bot verification or a login. Open the chapter on the source site and paste the content into the form."
      : message;
  },
};
