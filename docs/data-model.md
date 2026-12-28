# Data model

← [Back to the README](../README.md)

| Table | Holds |
| --- | --- |
| `stories` | One row per book: title, description, timestamps |
| `chapters` | Ordered chapters (`story_id`, `chapter_number`, `title`, `content`) |
| `chapter_audios` | Per chapter + voice: status, content hash, `audio_id`, measured duration, generation rate |
| `audios` | The MP3 itself (`audio_data`) and its hash |
| `audio_chunks` | Cached chunk audio, so unchanged text is never spoken twice |
| `chapter_progress` | Position per chapter and the `listened` latch |
| `playback_settings` | Single row: last voice, playback rate, volume |

The cache is per chapter, not global: two chapters with identical text are still generated separately. `001_init.sql` creates exactly these seven tables; the backend's `ensure_schema()` adds columns and indexes that arrived later (such as `chapter_audios.rate`), so a fresh database and an upgraded one converge on the same shape. The `douyin_*` tables in the same schema belong to a sibling project and are never touched.

## What the cache guarantees

- **Text change ⇒ new audio.** `SHA256(voice + content + rate + assembly version)` is the key; editing a chapter invalidates its MP3 and queues a new job.
- **Same text again ⇒ no speech.** If the key still matches, the stored MP3 is served as-is.
- **Deleting a story deletes its bytes.** The handler first removes the `audios` rows for that story's chapters, then the story itself, whose `ON DELETE CASCADE` takes chapters, `chapter_audios`, `audio_chunks` and `chapter_progress`. Because the MP3s are `LONGBLOB`s, the request takes about as long as the audio is large — a 15-chapter book with generated audio is a few hundred MB, so a couple of seconds. Space is reused by InnoDB afterwards, not returned to the operating system; `OPTIMIZE TABLE` returns it if you need the disk back.
