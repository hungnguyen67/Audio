import { AppError } from "../errors.js";

const ALLOWED_HOSTS = [
  "douyin.com",
  "iesdouyin.com",
  "douyinvod.com",
  "douyinpic.com",
  "byteimg.com",
  "bytecdn.cn",
  "bytecdn.com",
  "pstatp.com",
  "snssdk.com",
  "bytefcdn.com",
  "ibytedtos.com",
  "zjcdn.com",
  "bytescm.com",
  "bytegecko.com",
  "bytedance.com",
];
const ALLOWED_ENTRY_HOSTS = new Set([
  "douyin.com",
  "www.douyin.com",
  "v.douyin.com",
  "iesdouyin.com",
  "www.iesdouyin.com",
]);
const ALLOWED_MEDIA_HOSTS = [
  "douyin.com",
  "douyinvod.com",
  "douyinpic.com",
  "byteimg.com",
  "bytefcdn.com",
  "ibytedtos.com",
  "snssdk.com",
  "bytedance.com",
  "zjcdn.com",
];
const TRAILING_PUNCTUATION = /[,，。;；、)）\]】]+$/u;

function isAllowedHost(hostname) {
  const host = hostname.toLowerCase().replace(/\.$/, "");
  return ALLOWED_HOSTS.some((domain) => host === domain || host.endsWith(`.${domain}`));
}

export function extractDouyinUrl(rawInput) {
  if (typeof rawInput !== "string" || !rawInput.trim()) {
    throw new AppError(400, "Vui lòng nhập đường link hoặc đoạn văn bản chia sẻ từ Douyin.");
  }

  const match = rawInput.match(/https?:\/\/[^\s"'<>]+/i);
  if (!match) {
    throw new AppError(400, "Không tìm thấy liên kết Douyin hợp lệ trong nội dung nhập.");
  }

  let url;
  try {
    url = new URL(match[0].replace(TRAILING_PUNCTUATION, ""));
  } catch {
    throw new AppError(400, "Liên kết không hợp lệ.");
  }

  if (
    !["http:", "https:"].includes(url.protocol) ||
    url.username ||
    url.password ||
    !ALLOWED_ENTRY_HOSTS.has(url.hostname.toLowerCase().replace(/\.$/, "")) ||
    url.port
  ) {
    throw new AppError(400, "Chỉ hỗ trợ liên kết từ Douyin.");
  }

  return url.href;
}

export function isAllowedDouyinHost(hostname) {
  return isAllowedHost(hostname);
}

export function isAllowedDouyinMediaUrl(value) {
  try {
    const url = new URL(value);
    return (
      url.protocol === "https:" &&
      !url.username &&
      !url.password &&
      !url.port &&
      ALLOWED_MEDIA_HOSTS.some((domain) => {
        const host = url.hostname.toLowerCase().replace(/\.$/, "");
        return host === domain || host.endsWith(`.${domain}`);
      })
    );
  } catch {
    return false;
  }
}
