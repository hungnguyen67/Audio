import { jsonRequest, requestJson } from "../../shared/api/client";

const CHAPTER_ID_PATTERN = /^[a-f0-9]{32}$/;

export const audioApi = {
  /** `rate` is the speed the reader speaks at when the audio is generated. */
  createJob: (chapterId, voice, rate = 1) => {
    if (typeof chapterId !== "string" || !CHAPTER_ID_PATTERN.test(chapterId)) {
      throw new Error("Invalid chapter id. Reload the chapter list.");
    }
    return requestJson(
      `/api/chapters/${chapterId}/audio-jobs?voice=${encodeURIComponent(voice)}&rate=${rate}`,
      { method: "POST" },
    );
  },
  getJob: (jobId) => requestJson(`/api/audio-jobs/${jobId}`),
};

export const progressApi = {
  getPlaybackState: (chapterId) => requestJson(`/api/playback-state/${chapterId}`),
  savePlaybackState: (chapterId, body, { keepalive = false } = {}) =>
    requestJson(`/api/playback-state/${chapterId}`, jsonRequest("PUT", body, { keepalive })),
  /** Shared settings without a chapter: the reading speed matters before any chapter is open. */
  saveSettings: (settings) => requestJson("/api/playback-settings", jsonRequest("PUT", settings)),
};
