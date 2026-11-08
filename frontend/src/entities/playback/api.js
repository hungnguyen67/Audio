import { jsonRequest, requestJson } from "../../shared/api/client";

const CHAPTER_ID_PATTERN = /^[a-f0-9]{32}$/;

export const audioApi = {
  createJob: (chapterId, voice) => {
    if (typeof chapterId !== "string" || !CHAPTER_ID_PATTERN.test(chapterId)) {
      throw new Error("Mã chương không hợp lệ. Hãy tải lại danh sách chương.");
    }
    return requestJson(
      `/api/chapters/${chapterId}/audio-jobs?voice=${encodeURIComponent(voice)}`,
      { method: "POST" },
    );
  },
  getJob: (jobId) => requestJson(`/api/audio-jobs/${jobId}`),
};

export const progressApi = {
  getPlaybackState: (chapterId) => requestJson(`/api/playback-state/${chapterId}`),
  savePlaybackState: (chapterId, body, { keepalive = false } = {}) =>
    requestJson(`/api/playback-state/${chapterId}`, jsonRequest("PUT", body, { keepalive })),
  getStoryProgress: (storyId) => requestJson(`/api/story-progress/${storyId}`),
  saveStoryProgress: (storyId, chapter) =>
    requestJson(
      `/api/story-progress/${storyId}`,
      jsonRequest("PUT", { chapterId: chapter.id, chapterNumber: chapter.number }),
    ),
};
