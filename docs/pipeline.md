# Audio pipeline

What happens between "queue this chapter" and a playable MP3. Per-voice behaviour of the TTS clients is in [`../backend/README.md`](../backend/README.md).

← [Back to the README](../README.md)

```mermaid
flowchart LR
  UI["React app"] -->|"POST /api/chapters/:id/audio-jobs"| API["Axum API"]
  API --> ROW["chapter_audios: generating"]
  W["Worker, 60 s loop"] --> ROW
  ROW --> EDGE{"Edge TTS"}
  EDGE -->|"no audio / voice refused"| GOOGLE["Google Translate TTS"]
  EDGE --> FF["FFmpeg: trim, clamp pauses, encode"]
  GOOGLE --> FF
  FF --> BLOB["audios.audio_data"]
  BLOB -->|"GET /api/audio/:id, Range + ETag"| UI
```

1. **Queue** — a job marks the chapter `generating` with a 30 min lease; the worker sweeps stale and failed rows every 60 s, retries failures after 3 min and resets interrupted rows on startup.
2. **Chunk** — text is cut on punctuation into pieces of at most 30 words / 3 000 bytes, hashed (`voice + text + rate`) and reused from `audio_chunks` when already spoken.
3. **Speak** — Edge TTS runs at `TTS_CONCURRENCY` (default 5) with three attempts; after two consecutive silent answers Edge is suspended for 10 min and chunks go to the Google fallback.
4. **Shape** — every chunk gets its lead trimmed and its pauses clamped to `AUDIO_PAUSE_SECONDS` (0.75 s), which is what turns the TTS's own 0.9 s sentence gaps into an audiobook pace.
5. **Assemble** — chunks are joined with a stream copy, one encode per chapter: MP3, 24 kHz mono, 64 kbps — small enough to stream over localhost even at 3×.
6. **Serve** — `SHA256(voice + content + rate + assembly version)` decides whether the stored MP3 is still valid, and `GET /api/audio/:id` answers `Range` requests and `304`s on a matching `ETag`.

The worker is also what fills an empty library on its own: when nothing else is generating, it picks the next chapter with no audio and speaks it at `1×`. That is why a freshly imported book slowly becomes listenable without anyone pressing play — and why the database grows by the size of the audio, not by the size of the text. See [data-model.md](data-model.md) for what that means when a story is deleted.
