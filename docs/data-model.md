# Data model

← [Back to the README](../README.md)

| Table | Holds |
| --- | --- |
| `stories` | One row per book: title, description, timestamps |
| `chapters` | Ordered chapters (`story_id`, `chapter_number`, `title`, `content`), plus `content_digest` — the text's SHA-256, kept in sync by MySQL |
| `chapter_audios` | Per chapter + voice: status, content hash, `audio_id`, measured duration, generation rate, chunk count |
| `audios` | The MP3 itself (`audio_data`), its hash and its size (`audio_bytes`) |
| `audio_chunks` | Scratch chunks of a chapter that is still being spoken; emptied as soon as its MP3 exists |
| `chapter_progress` | Position per chapter and the `listened` latch |
| `playback_settings` | Single row: last voice, playback rate (listening speed), reading speed (`generate_rate`, the speed TTS renders at), volume |

The cache is per chapter, not global: two chapters with identical text are still generated separately. `001_init.sql` creates exactly these seven tables; the backend's `ensure_schema()` adds columns and indexes that arrived later (such as `chapter_audios.rate`), so a fresh database and an upgraded one converge on the same shape. The `douyin_*` tables in the same schema belong to a sibling project and are never touched.

## What the cache guarantees

- **Text change ⇒ new audio.** `SHA256(voice + content + rate + assembly version)` is the key; editing a chapter invalidates its MP3 and queues a new job.
- **Same text again ⇒ no speech.** If the key still matches, the stored MP3 is served as-is.
- **Finished chapter ⇒ no chunks.** Assembly marks the chapter `ready` and deletes its `audio_chunks` rows in one transaction, so a ready chapter carries one MP3 and nothing else. Rows that survived an older build are dropped on the next start; only chunks of an unfinished or failed chapter remain, and those are what a retry reuses.
- **Deleting answers before the bytes are gone.** The MP3 rows are the only big ones, and dropping a few hundred megabytes of them drags InnoDB's undo log and the binlog's full before-image behind every commit — seconds of waiting for the library, which only needs the rows gone. So the handler collects the audio ids, deletes the story (its `ON DELETE CASCADE` takes chapters, `chapter_audios` and `chapter_progress`) in one small transaction, and answers; the collected MP3s leave afterwards in background batches of `AUDIO_PURGE_BATCH` rows. A chapter delete follows the same order. A restart in the middle of a purge leaves at most a handful of unreferenced MP3s, and `prune_orphan_audio` at startup drops them. Space is reused by InnoDB afterwards, not returned to the operating system; `OPTIMIZE TABLE` returns it if you need the disk back.

## Columns that keep reads short

Three stored values exist so that reading the library, revalidating a play and watching a job never touch the big payloads:

- `chapters.content_digest` — a `STORED` generated column over `SHA2(content, 256)`. The digest is computed once when a chapter is written; the list and the prefetch query compare against it instead of hashing every chapter's text on every read. It matches the Rust `chapter_content_hash` byte for byte (SHA-256 over the UTF-8 text).
- `audios.audio_bytes` — the size of the finished MP3, written at assembly and backfilled at startup for rows that predate it. `GET /api/audio/:id` answers a `304` from this and the hash alone, without loading megabytes of `audio_data` to measure them.
- `chapter_audios.total_chunks` — counted once when a run starts. Polling `GET /api/audio-jobs/:id` used to split the whole chapter text again just to report a total; rows written before this column are counted once and the answer is stored.
