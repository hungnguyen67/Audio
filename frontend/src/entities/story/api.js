import { jsonRequest, requestJson } from "../../shared/api/client";

export const storiesApi = {
  list: () => requestJson("/api/stories"),
  create: (title) => requestJson("/api/stories", jsonRequest("POST", { title })),
  update: (id, title) => requestJson(`/api/stories/${id}`, jsonRequest("PUT", { title })),
  remove: (id) => requestJson(`/api/stories/${id}`, { method: "DELETE" }),
  // Asks the server to build this story's audio ahead of the first click; the chapter is only a
  // hint about where the listener left off.
  prefetch: (id, chapterId) =>
    requestJson(`/api/stories/${id}/prefetch`, jsonRequest("POST", chapterId ? { chapterId } : {})),
};
