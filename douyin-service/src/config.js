function positiveInteger(value, fallback, name) {
  if (value === undefined || value === "") return fallback;
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < 1) {
    throw new Error(`${name} must be a positive integer.`);
  }
  return parsed;
}

function portNumber(value) {
  const port = positiveInteger(value, 5005, "AUDIO_DOUYIN_PORT");
  if (port > 65535) throw new Error("AUDIO_DOUYIN_PORT must be between 1 and 65535.");
  return port;
}

export const config = {
  host: process.env.HOST?.trim() || "127.0.0.1",
  port: portNumber(
    process.env.AUDIO_DOUYIN_PORT ?? process.env.DOUYIN_PORT,
  ),
  maxPages: positiveInteger(process.env.DOUYIN_MAX_PAGES, 2, "DOUYIN_MAX_PAGES"),
  browserPath: process.env.BROWSER_PATH?.trim() || null,
};
