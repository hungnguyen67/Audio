import test from "node:test";
import assert from "node:assert/strict";
import { AppError } from "../src/errors.js";
import {
  normalizeAwemeDetail,
  normalizePageFallback,
} from "../src/extractor/normalize.js";

test("normalizes detail into the frontend response shape", () => {
  const result = normalizeAwemeDetail({
    aweme_id: "123",
    desc: "Video title",
    video: {
      duration: 4200,
      play_addr: { url_list: ["https://media.douyinvod.com/video.mp4"] },
      bit_rate: [{
        gear_name: "1080p",
        bit_rate: 2000,
        play_addr: {
          width: 1920,
          height: 1080,
          url_list: ["https://media.douyinvod.com/1080.mp4"],
        },
      }],
    },
    author: { nickname: "Creator" },
    statistics: { digg_count: 7 },
    music: { title: "Song" },
  });

  assert.equal(result.aweme_id, "123");
  assert.equal(result.duration, 4);
  assert.equal(result.direct_video_url, "https://media.douyinvod.com/1080.mp4");
  assert.equal(result.author.nickname, "Creator");
  assert.equal(result.stats.likes, 7);
  assert.equal(result.music.title, "Song");
});

test("uses a measured page duration for fallback extraction", () => {
  const result = normalizePageFallback({
    title: "Video - 抖音",
    src: "https://media.douyinvod.com/video.mp4",
    duration: 12.4,
  });

  assert.equal(result.duration, 12);
  assert.equal(result.direct_video_url, "https://media.douyinvod.com/video.mp4");
});

test("does not return unusable fallback data without duration", () => {
  assert.throws(() => normalizePageFallback({
    title: "Video",
    src: "https://media.douyinvod.com/video.mp4",
    duration: 0,
  }), AppError);
});

test("rejects detail without a supported video URL or a measurable duration", () => {
  assert.throws(() => normalizeAwemeDetail({
    video: {
      duration: 0,
      play_addr: { url_list: ["https://example.com/video.mp4"] },
    },
  }), AppError);
});
