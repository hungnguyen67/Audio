# Audio pipeline

What happens between "queue this chapter" and a playable MP3. Per-voice behaviour of the TTS clients is in [`../backend/README.md`](../backend/README.md).

← [Back to the README](../README.md)

```mermaid
flowchart LR
  UI["React app"] -->|"POST /api/chapters/:id/audio-jobs"| API["Axum API"]
  API --> ROW["chapter_audios: generating"]
  PREFETCH["Prefetch: 10 chapters ahead"] --> ROW
  ROW --> EDGE{"Edge TTS"}
  EDGE -->|"no audio / voice refused"| GOOGLE["Google Translate TTS"]
  EDGE --> FF["FFmpeg: trim, clamp pauses, encode"]
  GOOGLE --> FF
  FF --> BLOB["audios.audio_data"]
  FF -->|"same transaction"| DROP["Delete audio_chunks rows"]
  BLOB -->|"GET /api/audio/:id, Range + ETag"| UI
```

1. **Queue** — a job marks the chapter `generating` with a 30 min lease; failed rows are retried after 3 min and interrupted rows are reset on startup.
2. **Chunk** — text is cut on punctuation into pieces of at most 30 words / 3 000 bytes, hashed (`voice + text + rate`) and reused from `audio_chunks` when already spoken. The chunks are scratch space for one unfinished chapter, never a store.
3. **Speak** — Edge TTS runs at `TTS_CONCURRENCY` (default 5) with three attempts; after two consecutive silent answers Edge is suspended for 10 min and chunks go to the Google fallback.
4. **Shape** — every chunk gets its lead trimmed and its pauses clamped to `AUDIO_PAUSE_SECONDS` (0.75 s), which is what turns the TTS's own 0.9 s sentence gaps into an audiobook pace.
5. **Assemble** — chunks are joined with a stream copy, one encode per chapter: MP3, 24 kHz mono, 64 kbps — small enough to stream over localhost even at 3×.
6. **Release** — the same transaction that marks the chapter `ready` deletes its `audio_chunks` rows. The MP3 is the finished article; keeping the chunks would double the bytes of every finished chapter and make a story delete drag them all out of InnoDB. A rollback leaves the chunks in place, so a retry still reuses them.
7. **Serve** — `SHA256(voice + content + rate + assembly version)` decides whether the stored MP3 is still valid, and `GET /api/audio/:id` answers `Range` requests and `304`s from the stored hash and `audio_bytes`, without reading the file itself.

Nothing is generated before it is asked for — but "asked for" starts earlier than the click. Opening a story tells the backend to build that story ahead, one chapter at a time, starting at the chapter the listener left off on and continuing forward; pressing play updates the same pointer, and a finished chapter hands over to a file that already exists instead of a spinner. The work never leaves the story the listener is in, and it stops once that story is complete. `AUTO_AUDIO=off` disables it; `AUTO_AUDIO_PREFETCH_CHAPTERS` caps how far ahead of the listener it looks (default `10`, about ten hours of listening, so the next chapter is ready without a 600-chapter book being rendered end to end; two chapters behind are kept as well, and `0` means the whole story).
