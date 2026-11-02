import { Router } from "express";
import { AppError } from "../errors.js";
import { extractDouyinVideo } from "../extractor/index.js";

export const douyinRouter = Router();

douyinRouter.get("/health", (_req, res) => {
  res.json({ status: "ok", service: "douyin-service" });
});

douyinRouter.post("/extract", async (req, res) => {
  const input = req.body?.url || req.body?.text;
  if (typeof input !== "string" || !input.trim()) {
    throw new AppError(400, "Vui lòng cung cấp link hoặc nội dung chia sẻ Douyin.");
  }

  const data = await extractDouyinVideo(input);
  res.json({ success: true, data });
});
