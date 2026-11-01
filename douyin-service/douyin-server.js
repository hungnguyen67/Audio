import express from 'express';
import cors from 'cors';
import { extractDouyinVideo } from './douyin-extractor.js';

const app = express();
const PORT = process.env.DOUYIN_PORT || 5005;

app.use(cors());
app.use(express.json());

app.get('/api/douyin/health', (req, res) => {
  res.json({ status: 'ok', service: 'douyin-service' });
});

app.post('/api/douyin/extract', async (req, res) => {
  try {
    const { url, text } = req.body;
    const input = url || text;
    if (!input) {
      return res.status(400).json({
        success: false,
        error: 'Vui lòng cung cấp link hoặc nội dung chia sẻ Douyin!'
      });
    }

    const data = await extractDouyinVideo(input);
    return res.json({
      success: true,
      data
    });
  } catch (error) {
    console.error('[Douyin Service /api/douyin/extract Error]:', error);
    return res.status(500).json({
      success: false,
      error: error.message || 'Lỗi xử lý trích xuất video'
    });
  }
});

app.listen(PORT, '127.0.0.1', () => {
  console.log(`[Douyin Service] Running at http://127.0.0.1:${PORT}`);
});
