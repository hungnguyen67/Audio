import test from "node:test";
import assert from "node:assert/strict";
import { TtlCache } from "../src/lib/cache.js";
import { createLimiter } from "../src/lib/limiter.js";
import { AppError } from "../src/errors.js";

test("cache deduplicates requests in flight and reuses successful results", async () => {
  const cache = new TtlCache({ ttlMs: 1000, maxEntries: 2 });
  let calls = 0;
  let release;
  const create = () => {
    calls += 1;
    return new Promise((resolve) => {
      release = resolve;
    });
  };

  const first = cache.getOrCreate("key", create);
  const second = cache.getOrCreate("key", create);
  await Promise.resolve();
  release("result");

  assert.deepEqual(await Promise.all([first, second]), ["result", "result"]);
  assert.equal(await cache.getOrCreate("key", create), "result");
  assert.equal(calls, 1);
});

test("limiter enforces active and queued request limits", async () => {
  const limit = createLimiter(1, 1);
  let releaseFirst;
  const first = limit(() => new Promise((resolve) => {
    releaseFirst = resolve;
  }));
  const second = limit(() => "second");
  const rejected = limit(() => "third");

  await assert.rejects(rejected, AppError);
  releaseFirst("first");
  assert.equal(await first, "first");
  assert.equal(await second, "second");
});
