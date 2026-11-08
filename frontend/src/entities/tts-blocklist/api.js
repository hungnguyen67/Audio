import { jsonRequest, requestJson } from "../../shared/api/client";

const endpoint = "/api/tts-blocklist";
let cachedEntries = null;

export const ttsBlocklistApi = {
  list: async () => {
    cachedEntries = await requestJson(endpoint, { cache: "no-store" });
    return cachedEntries;
  },
  getCached: () => cachedEntries,
  create: (entry) => requestJson(endpoint, jsonRequest("POST", entry)),
  update: (entry) => requestJson(endpoint, jsonRequest("PUT", entry)),
  remove: (word) => requestJson(endpoint, jsonRequest("DELETE", { word })),
};
