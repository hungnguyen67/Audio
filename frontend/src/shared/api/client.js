export async function requestJson(url, options) {
  const response = await fetch(url, options);
  const body = await response.text();

  if (response.status === 204 && !body) return null;

  let result;
  try {
    result = JSON.parse(body);
  } catch {
    if (!response.ok) {
      const isHtml = response.headers.get("content-type")?.includes("text/html");
      const details = isHtml
        ? " The server returned an error page instead of JSON; check the backend log."
        : body.trim()
          ? ` ${body.trim().slice(0, 300)}`
          : "";
      throw new Error(`The API returned HTTP ${response.status}.${details}`);
    }
    throw new Error(`The API returned data that is not JSON (HTTP ${response.status}).`);
  }

  if (!response.ok) {
    const error = new Error(result.message || "The request failed.");
    error.status = response.status;
    throw error;
  }
  return result;
}

export const jsonRequest = (method, body, extra = {}) => ({
  method,
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(body),
  ...extra,
});
