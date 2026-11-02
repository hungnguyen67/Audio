import test from "node:test";
import assert from "node:assert/strict";
import { AppError } from "../src/errors.js";
import { extractDouyinUrl } from "../src/lib/url.js";

test("extracts a Douyin URL from shared text and strips trailing punctuation", () => {
  assert.equal(
    extractDouyinUrl("Video đây: https://v.douyin.com/abc123/。"),
    "https://v.douyin.com/abc123/",
  );
});

test("rejects hosts outside the supported Douyin entry points", () => {
  for (const input of [
    "https://example.com/video",
    "https://douyin.com.example.org/video",
    "http://127.0.0.1:5005/",
    "https://user:pass@www.douyin.com/video",
    "https://v.douyin.com:8443/video",
  ]) {
    assert.throws(() => extractDouyinUrl(input), AppError);
  }
});

test("requires a link", () => {
  assert.throws(() => extractDouyinUrl("no link"), {
    name: "AppError",
    status: 400,
  });
});
