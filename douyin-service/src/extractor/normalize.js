import { AppError } from "../errors.js";
import { isAllowedDouyinMediaUrl } from "../lib/url.js";

function uniqueUrls(urls) {
  return [
    ...new Set(
      urls.filter((url) => typeof url === "string" && isAllowedDouyinMediaUrl(url)),
    ),
  ];
}

export function normalizeAwemeDetail(awemeDetail, observedMediaUrls = []) {
  const video = awemeDetail.video || {};
  const author = awemeDetail.author || {};
  const stats = awemeDetail.statistics || {};
  const music = awemeDetail.music || {};
  const playAddrList = uniqueUrls(video.play_addr?.url_list || []);
  const observedUrls = uniqueUrls(observedMediaUrls);

  const bitrates = (video.bit_rate || [])
    .map((bitrate) => ({
      gear_name: bitrate.gear_name || "Standard",
      quality_type: bitrate.quality_type,
      bit_rate: bitrate.bit_rate,
      width: bitrate.play_addr?.width,
      height: bitrate.play_addr?.height,
      url: bitrate.play_addr?.url_list?.[0],
    }))
    .filter((bitrate) => isAllowedDouyinMediaUrl(bitrate.url));

  const bestUrl =
    bitrates.find((bitrate) => bitrate.gear_name?.includes("1080"))?.url ||
    bitrates.find((bitrate) => bitrate.gear_name?.includes("720"))?.url ||
    bitrates[0]?.url ||
    playAddrList[0] ||
    observedUrls[0];
  const videoUrls = uniqueUrls([
    ...bitrates.map((bitrate) => bitrate.url),
    ...playAddrList,
    ...observedUrls,
  ]);
  const musicUrl = music.play_url?.url_list?.[0] || "";
  const duration = Math.round(Number(video.duration) / 1000);
  if (!Number.isFinite(duration) || duration < 1 || !bestUrl) {
    throw new AppError(422, "Không thể lấy video hoặc thời lượng từ liên kết Douyin.");
  }

  return {
    aweme_id: awemeDetail.aweme_id,
    desc: awemeDetail.desc || "Video Douyin",
    create_time: awemeDetail.create_time,
    duration,
    author: {
      nickname: author.nickname || "Tác giả",
      avatar: author.avatar_thumb?.url_list?.[0] || author.avatar_medium?.url_list?.[0] || "",
      signature: author.signature || "",
      sec_uid: author.sec_uid || "",
      unique_id: author.unique_id || author.short_id || "",
    },
    stats: {
      likes: stats.digg_count || 0,
      comments: stats.comment_count || 0,
      shares: stats.share_count || 0,
      collects: stats.collect_count || 0,
    },
    cover: video.origin_cover?.url_list?.[0] || video.cover?.url_list?.[0] || "",
    dynamic_cover: video.dynamic_cover?.url_list?.[0] || "",
    direct_video_url: bestUrl,
    video_urls: videoUrls,
    bitrates: bitrates.length ? bitrates : bestUrl ? [{ gear_name: "HD Quality", url: bestUrl }] : [],
    music: music.title || musicUrl
      ? { title: music.title || "Nhạc nền", author: music.author || "", url: musicUrl }
      : null,
  };
}

export function normalizePageFallback({ title, src, duration }, observedMediaUrls = []) {
  const videoUrls = uniqueUrls([src, ...observedMediaUrls]);
  const measuredDuration = Number(duration);
  const durationSeconds = Number.isFinite(measuredDuration)
    ? Math.round(measuredDuration)
    : 0;
  const bestUrl = videoUrls[0];
  if (!bestUrl || durationSeconds < 1) {
    throw new AppError(
      422,
      "Không thể lấy video hoặc thời lượng từ liên kết này. Video có thể đã bị xóa, riêng tư hoặc Douyin đã thay đổi trang.",
    );
  }

  return {
    aweme_id: "unknown",
    desc: (title || "").replace(" - 抖音", "").trim() || "Video Douyin",
    duration: durationSeconds,
    author: { nickname: "Douyin Creator", avatar: null, signature: "" },
    stats: { likes: 0, comments: 0, shares: 0, collects: 0 },
    cover: null,
    direct_video_url: bestUrl,
    video_urls: videoUrls,
    bitrates: videoUrls.map((url, index) => ({
      gear_name: `Tùy chọn ${index + 1}`,
      quality_type: index,
      url,
    })),
    music: null,
  };
}
