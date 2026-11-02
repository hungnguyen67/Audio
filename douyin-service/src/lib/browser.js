import fs from "node:fs";
import puppeteer from "puppeteer-core";
import { config } from "../config.js";
import { AppError } from "../errors.js";

let browser;
let launchPromise;

function findBrowserPath() {
  const candidates = [
    config.browserPath,
    ...(process.platform === "win32"
      ? [
          "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
          "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
          "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
          "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
        ]
      : process.platform === "darwin"
        ? [
            "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
            "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
          ]
        : ["/usr/bin/google-chrome", "/usr/bin/chromium", "/usr/bin/chromium-browser"]),
  ].filter(Boolean);

  const executablePath = candidates.find((candidate) => fs.existsSync(candidate));
  if (!executablePath) {
    throw new AppError(
      503,
      "Không tìm thấy Chrome hoặc Edge. Cài trình duyệt hoặc cấu hình BROWSER_PATH.",
    );
  }
  return executablePath;
}

export async function getBrowser() {
  if (browser?.connected) return browser;
  if (launchPromise) return launchPromise;

  launchPromise = (async () => {
    try {
      browser = await puppeteer.launch({
        executablePath: findBrowserPath(),
        headless: true,
        args: [
          "--no-sandbox",
          "--disable-setuid-sandbox",
          "--disable-blink-features=AutomationControlled",
          "--disable-features=IsolateOrigins,site-per-process",
          "--mute-audio",
          "--window-size=1280,800",
          "--disable-dev-shm-usage",
        ],
      });
      const launchedBrowser = browser;
      launchedBrowser.once("disconnected", () => {
        if (browser === launchedBrowser) browser = null;
      });
      return launchedBrowser;
    } catch (error) {
      if (error instanceof AppError) throw error;
      console.error("[Douyin Service] Browser launch failed:", error);
      throw new AppError(503, "Không thể khởi động Chrome hoặc Edge.");
    } finally {
      launchPromise = null;
    }
  })();

  return launchPromise;
}

export async function closeBrowser() {
  if (launchPromise) await launchPromise;
  const current = browser;
  browser = null;
  if (current?.connected) await current.close();
}
