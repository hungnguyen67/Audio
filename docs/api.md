# HTTP API

← [Back to the README](../README.md)

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` / `POST` | `/api/stories` | List with chapter and audio counts; create |
| `PUT` / `DELETE` | `/api/stories/{id}` | Rename / delete (cascades to chapters; their MP3s are released in the background) |
| `POST` | `/api/stories/{id}/prefetch` | Build this story's audio ahead of the click; optional `chapterId` says where the listener left off |
| `GET` / `PUT` / `DELETE` | `/api/chapters/{id}` | One chapter with its content |
| `POST` | `/api/chapters` | Create or replace one chapter |
| `POST` | `/api/chapters/bulk` | Save many chapters in one request |
| `POST` | `/api/chapters/{id}/audio-jobs` | Queue speech for a chapter |
| `GET` | `/api/audio-jobs/{id}` | Job status for the polling UI |
| `GET` | `/api/audio/{id}` | Stream the MP3 (`Range`, `ETag`) |
| `GET` / `PUT` | `/api/playback-state/{id}` | Stored position, the settings and the reading in force (`renderRate`) |
| `PUT` | `/api/playback-settings` | Voice, listening speed, reading speed and volume without a chapter open |
| `POST` | `/api/import-epub` | Parse an uploaded EPUB into text chapters |
| `GET` | `/api/runtime-info` | Edge breaker state, fallback state, chunk counters |

Anything else falls back to `frontend/dist/index.html`, so client routes survive a refresh.

## Conventions

- Errors are JSON `{ "message": "…" }` with a status the UI renders directly: `400` for an unusable voice or reading speed, `404` for a missing story or chapter.
- `voice` must be `edge:vi-VN-HoaiMyNeural`; `rate` must be one of `1`, `0.9`, `1.15`, `1.3`. Anything else is rejected before a job starts.
- The reading a chapter is built at is not the caller's alone: `POST /api/chapters/{id}/audio-jobs` raises the requested `rate` to the reading that matches the saved listening speed, and answers with the `rate` it booked (job polls do too). That is the same reading `GET /api/playback-state/{id}` reports as `renderRate`, and the one the chapter list counts as "with audio", so one speed cannot end up holding two copies of a chapter.
- `/api/stories/{id}/prefetch` answers `{ "status": "queued" | "empty" | "off", "chapterId": "…" }` immediately; the work itself runs one chapter at a time in the background, so the call never blocks.
- `/api/runtime-info` is for the launcher (`start-local.ps1` claims the port with it), not for the UI.
