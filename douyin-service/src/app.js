import express from "express";
import { AppError } from "./errors.js";
import { douyinRouter } from "./routes/douyin.routes.js";

export const app = express();

app.use(express.json({ limit: "64kb" }));
app.use("/api/douyin", douyinRouter);

app.use((error, _req, res, next) => {
  if (res.headersSent) return next(error);

  const status = error instanceof AppError
    ? error.status
    : Number.isInteger(error.status) && error.status >= 400 && error.status < 500
      ? error.status
      : 500;
  if (status >= 500 && !(error instanceof AppError)) {
    console.error("[Douyin Service] Unhandled request error:", error);
  }

  res.status(status).json({
    success: false,
    error: error instanceof AppError
      ? error.message
      : status === 400
        ? "Dữ liệu yêu cầu không hợp lệ."
        : status === 413
          ? "Nội dung gửi lên quá lớn."
          : "Lỗi xử lý yêu cầu.",
  });
});
