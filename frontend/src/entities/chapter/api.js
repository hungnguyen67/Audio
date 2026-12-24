import { jsonRequest, requestJson } from "../../shared/api/client";

export const chaptersApi = {
  get: (id, options) => requestJson(`/api/chapters/${id}`, options),
  create: (payload) => requestJson("/api/chapters", jsonRequest("POST", payload)),
  createMany: (storyId, chapters) =>
    requestJson("/api/chapters/bulk", jsonRequest("POST", { storyId, chapters })),
  update: (id, payload) => requestJson(`/api/chapters/${id}`, jsonRequest("PUT", payload)),
  remove: (id) => requestJson(`/api/chapters/${id}`, { method: "DELETE" }),
  importFromUrl: (url, { signal } = {}) =>
    requestJson("/api/import-chapter", {
      ...jsonRequest("POST", { url }),
      signal,
    }),
  importEpub: (file) => {
    const body = new FormData();
    body.append("file", file);
    return requestJson("/api/import-epub", { method: "POST", body });
  },
};
