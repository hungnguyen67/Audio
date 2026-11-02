import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { once } from "node:events";
import { app } from "../src/app.js";

test("health and input errors use the JSON API response shape", async (t) => {
  const server = createServer(app);
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => new Promise((resolve) => server.close(resolve)));

  const address = server.address();
  const baseUrl = `http://127.0.0.1:${address.port}`;

  const health = await fetch(`${baseUrl}/api/douyin/health`);
  assert.equal(health.status, 200);
  assert.deepEqual(await health.json(), {
    status: "ok",
    service: "douyin-service",
  });

  const missing = await fetch(`${baseUrl}/api/douyin/extract`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({}),
  });
  assert.equal(missing.status, 400);
  assert.equal((await missing.json()).success, false);

  const invalidHost = await fetch(`${baseUrl}/api/douyin/extract`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ url: "http://127.0.0.1:5005/" }),
  });
  assert.equal(invalidHost.status, 400);
  assert.equal((await invalidHost.json()).success, false);

  const invalidJson = await fetch(`${baseUrl}/api/douyin/extract`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: "{invalid json",
  });
  assert.equal(invalidJson.status, 400);
  assert.equal((await invalidJson.json()).success, false);
});
