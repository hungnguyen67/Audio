/**
 * Merge-to-MP3 download. One place owns the request shape, the content-type
 * check and the file name, so every entry point behaves the same.
 */
export async function downloadChaptersAsMp3(storyId, chapters, signal) {
  if (!chapters.length) throw new Error("Choose at least one chapter with audio.");

  const response = await fetch(`/api/stories/${storyId}/audio-download`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ chapter_ids: chapters.map((chapter) => chapter.id) }),
    signal,
  });

  const contentType = response.headers.get("content-type") || "";
  if (!response.ok || !contentType.toLowerCase().includes("audio/mpeg")) {
    const body = await response.text();
    let message = `The server did not return an MP3 file (HTTP ${response.status}).`;
    try {
      const payload = JSON.parse(body);
      if (payload.message) message = payload.message;
    } catch {
      if (contentType.toLowerCase().includes("text/html")) {
        message = "The backend was not restarted after the update. Restart it and try again.";
      }
    }
    throw new Error(message);
  }

  const blob = await response.blob();
  if (signal?.aborted) return;

  const numbers = chapters.map((chapter) => chapter.number).sort((left, right) => left - right);
  const first = numbers[0];
  const last = numbers[numbers.length - 1];
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `Chapter ${first === last ? first : `${first}-${last}`}.mp3`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
