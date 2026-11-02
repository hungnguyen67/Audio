import { config } from "../config.js";
import { TtlCache } from "../lib/cache.js";
import { createLimiter } from "../lib/limiter.js";
import { extractDouyinUrl } from "../lib/url.js";
import { scrapeDouyinVideo } from "./scrape.js";

const cache = new TtlCache({ ttlMs: 10 * 60 * 1000, maxEntries: 100 });
const limit = createLimiter(config.maxPages);

export function extractDouyinVideo(rawInput) {
  const targetUrl = extractDouyinUrl(rawInput);
  return cache.getOrCreate(targetUrl, () => limit(() => scrapeDouyinVideo(targetUrl)));
}
