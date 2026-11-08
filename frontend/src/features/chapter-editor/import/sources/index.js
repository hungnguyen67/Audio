import { metruyenchu } from "./metruyenchu";
import { metruyenchuVn } from "./metruyenchuVn";
import { truyenH } from "./truyenH";
import { truyenhTop } from "./truyenhTop";

// Thêm nguồn mới = thêm một file và đưa vào mảng này.
const SOURCES = [metruyenchu, metruyenchuVn, truyenH, truyenhTop];

const UNSUPPORTED_URL =
  "Hãy dùng link HTTPS metruyenchu.co/.../chuong-1, metruyenchu.com.vn/ten-truyen/chuong-1-ten-chuong, truyen-h.com/reader?story=...&chapter=1 hoặc truyenh.top/ten-truyen/chuong-1-ten-chuong.html.";

/** Thuần, không phụ thuộc React. Trả về { ok:false, error } hoặc { ok:true, source, urlForChapter(n) }. */
export function parseSourceUrl(raw) {
  const text = raw.trim();
  if (!text) return { ok: false, error: "Hãy nhập link chương." };

  let url;
  try {
    url = new URL(text);
  } catch {
    return { ok: false, error: "Link chương không hợp lệ." };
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
    return { ok: false, error: "Số chương trong link phải là số nguyên dương hợp lệ." };
  }

  return {
    ok: true,
    source,
    chapterNumber,
    urlForChapter: (chapterNumber) => source.buildUrl(url, chapterNumber),
  };
}
