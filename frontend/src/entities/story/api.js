import { jsonRequest, requestJson } from "../../shared/api/client";

export const storiesApi = {
  list: () => requestJson("/api/stories"),
  create: (title) => requestJson("/api/stories", jsonRequest("POST", { title })),
  update: (id, title) => requestJson(`/api/stories/${id}`, jsonRequest("PUT", { title })),
  remove: (id) => requestJson(`/api/stories/${id}`, { method: "DELETE" }),
  downloadAudios: async (id) => {
    const response = await fetch(`/api/stories/${id}/audio-download`);
    if (!response.ok) {
      let message = `Không thể tải audio (HTTP ${response.status}).`;
      try {
        const result = await response.json();
        if (result.message) message = result.message;
      } catch {
        // Keep the HTTP error when the server does not return JSON.
      }
      throw new Error(message);
    }
    return response.blob();
  },
};
