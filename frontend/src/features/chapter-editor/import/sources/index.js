import { metruyenchu } from "./metruyenchu";
import { metruyenchuVn } from "./metruyenchuVn";
import { truyenH } from "./truyenH";
import { truyenhTop } from "./truyenhTop";

// Adding a source means adding one file and listing it in this array.
const SOURCES = [metruyenchu, metruyenchuVn, truyenH, truyenhTop];

const UNSUPPORTED_URL =
  "Use an HTTPS link such as metruyenchu.co/.../chuong-1, metruyenchu.com.vn/ten-truyen/chuong-1-ten-chuong, truyen-h.com/reader?story=...&chapter=1 or truyenh.top/ten-truyen/chuong-1-ten-chuong.html.";

/** Pure, no React. Returns { ok:false, error } or { ok:true, source, urlForChapter(n) }. */
export function parseSourceUrl(raw) {
  const text = raw.trim();
  if (!text) return { ok: false, error: "Enter the chapter link." };

  let url;
  try {
    url = new URL(text);
  } catch {
    return { ok: false, error: "Invalid chapter link." };
  }

  const source = SOURCES.find((candidate) => candidate.matches(url));
  if (source && url.protocol === "http:") url.protocol = "https:";
  const unsafe =
    url.protocol !== "https:" || (url.port && url.port !== "443") || url.username || url.password;
  if (!source || unsafe) return { ok: false, error: UNSUPPORTED_URL };
  const chapterNumber = Number(
    url.pathname.match(/\/chuong-(\d+)(?:-[^/]*)?(?:\.html)?\/?$/i)?.[1] ||
      url.searchParams.get("chapter"),
  );
  if (!Number.isSafeInteger(chapterNumber) || chapterNumber < 1) {
    return { ok: false, error: "The chapter number in the link must be a valid positive integer." };
  }

  return {
    ok: true,
    source,
    chapterNumber,
    urlForChapter: (chapterNumber) => source.buildUrl(url, chapterNumber),
  };
}
