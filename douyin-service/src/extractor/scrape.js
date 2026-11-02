import { AppError } from "../errors.js";
import { isAllowedDouyinHost } from "../lib/url.js";
import { getBrowser } from "../lib/browser.js";
import { normalizeAwemeDetail, normalizePageFallback } from "./normalize.js";

const DETAIL_TIMEOUT_MS = 9000;
const NAVIGATION_TIMEOUT_MS = 30000;
const MAX_MEDIA_URLS = 30;

function isVideoResponse(url, contentType) {
  return (
    contentType.includes("video/") ||
    url.includes(".mp4") ||
    url.includes("video/tos/")
  ) && !url.includes("media-audio") && !url.includes("uuu_265.mp4");
}

export async function scrapeDouyinVideo(targetUrl) {
  const browser = await getBrowser();
  const context = await browser.createBrowserContext();
  let page;
  try {
    page = await context.newPage();
    await page.setUserAgent(
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
    );
    await page.setViewport({ width: 1280, height: 800 });
    await page.setRequestInterception(true);

    page.on("request", (request) => {
      let allowed = false;
      try {
        const requestUrl = new URL(request.url());
        allowed =
          ["http:", "https:"].includes(requestUrl.protocol) &&
          isAllowedDouyinHost(requestUrl.hostname);
      } catch {
        allowed = false;
      }

      const action = allowed ? request.continue() : request.abort("blockedbyclient");
      action.catch((error) => {
        if (!page.isClosed()) console.warn("[Douyin Service] Request handling failed:", error);
      });
    });

    let awemeDetail = null;
    const mediaUrls = new Set();
    let resolveDetail;
    const detailReady = new Promise((resolve) => {
      resolveDetail = resolve;
    });

    page.on("response", async (response) => {
      const url = response.url();
      const contentType = response.headers()["content-type"] || "";
      if (isVideoResponse(url, contentType) && mediaUrls.size < MAX_MEDIA_URLS) {
        mediaUrls.add(url);
      }
      if (!url.includes("aweme/v1/web/aweme/detail")) return;
      try {
        const json = await response.json();
        if (json?.aweme_detail) {
          awemeDetail = json.aweme_detail;
          resolveDetail();
        }
      } catch {
        // The response can be an anti-bot or non-JSON response.
      }
    });

    try {
      await page.goto(targetUrl, {
        waitUntil: "domcontentloaded",
        timeout: NAVIGATION_TIMEOUT_MS,
      });
    } catch (error) {
      if (error.name === "TimeoutError") {
        throw new AppError(504, "Douyin không phản hồi kịp thời. Vui lòng thử lại.");
      }
      throw new AppError(502, "Không thể mở liên kết Douyin.");
    }

    let detailTimeout;
    await Promise.race([
      detailReady,
      new Promise((resolve) => {
        detailTimeout = setTimeout(resolve, DETAIL_TIMEOUT_MS);
      }),
    ]);
    clearTimeout(detailTimeout);

    if (awemeDetail) return normalizeAwemeDetail(awemeDetail, [...mediaUrls]);

    const pageInfo = await page.evaluate(() => {
      const video = document.querySelector("video");
      return {
        title: document.title || "",
        src: video ? video.currentSrc || video.src || "" : "",
        duration: video?.duration || 0,
      };
    });
    return normalizePageFallback(pageInfo, [...mediaUrls]);
  } finally {
    try {
      await context.close();
    } catch (error) {
      console.warn("[Douyin Service] Could not close browser context:", error);
    }
  }
}
