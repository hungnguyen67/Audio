FROM node:22-bookworm-slim

ENV HOST=0.0.0.0 \
    AUDIO_DOUYIN_PORT=5005 \
    BROWSER_PATH=/usr/bin/chromium

RUN apt-get update \
    && apt-get install -y --no-install-recommends chromium \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app/douyin-service

COPY douyin-service/package.json douyin-service/package-lock.json ./
RUN npm ci --omit=dev

COPY douyin-service/ ./

EXPOSE 5005

CMD ["node", "douyin-server.js"]
