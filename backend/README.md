# backend — Audio Story Reader backend (Rust)

The single backend of the project: one static binary that serves the HTTP API, the generated
audio files and the `frontend/dist` build, generates audio with Edge TTS, and keeps the MySQL
tables in sync.

| Module | Lines | Responsibility |
| --- | --- | --- |
| `api.rs` | ~670 | routing, request/response mapping, validation |
| `jobs.rs` | ~750 | audio chunk queue, chunk persistence, story assembly |
| `import.rs` | ~715 | chapter scraping and EPUB import |
| `tts.rs` | ~555 | Edge TTS websocket client, retries, backoff, engine fallback |
| `google_tts.rs` | ~440 | Google TTS fallback (split, fetch, concatenate) |
| `html.rs` | ~350 | HTML/XML parser used by the importers |
| `drm.rs` | ~255 | `Sec-MS-GEC` token generator |
| `text.rs` | ~220 | text normalisation, chunking, content hashes |
| `audio.rs` | ~275 | ffmpeg trimming, concatenation, 2× export |
| `db.rs` | ~150 | pool creation and startup schema guards |
| `main.rs`, `config.rs`, `logging.rs` | ~215 | bootstrap, environment, log rotation |

## Build

The binary is built for `x86_64-pc-windows-gnu` with a static CRT, so it needs no MSVC, no
`libgcc_s.dll` and no `libwinpthread.dll`.

Prerequisites (any machine):

1. **rustup** with the `stable-x86_64-pc-windows-gnu` toolchain:
   `rustup toolchain install stable-x86_64-pc-windows-gnu`. `rust-toolchain.toml` and
   `.cargo/config.toml` pin the toolchain and the target; `start-local.ps1` puts cargo on `PATH`
   for the build.
2. **A MinGW-w64 linker.** `gcc` / `as` reachable on `PATH` is enough. If yours sits in a portable
   tree, set `MINGW_DIR` to it: the launcher adds `<MINGW_DIR>\bin` to `PATH` and passes
   `<MINGW_DIR>\lib` through `RUSTFLAGS`, so `rustc` reuses the import libraries instead of calling
   `dlltool` for each one.
3. **`libgcc_eh.a`** in that tree — w64devkit ships `libgcc.a` only, while the GNU linker driver
   asks for `libgcc_eh.a`; create it once with `ar rcs libgcc_eh.a` in
   `<MINGW_DIR>\lib\gcc\x86_64-w64-mingw32\<version>\`.

`..\start-local.ps1` rebuilds the release binary whenever it is missing or older than
`src\*.rs`, then starts backend and frontend. To build or test by hand:

```powershell
cargo build --release   # target\x86_64-pc-windows-gnu\release\audio-story-backend.exe
cargo test              # 21 unit tests
```

## Run

```powershell
$env:PORT = "50001"; .\target\x86_64-pc-windows-gnu\release\audio-story-backend.exe
```

Credentials come from the environment (or from the `.env` the launcher imports, one level above
this crate). `DB_PASSWORD` has no default: without it the binary exits with a one-line message
instead of guessing a password.

| Variable | Default |
| --- | --- |
| `HOST` | `127.0.0.1` |
| `PORT` | `50001` |
| `DB_HOST` / `DB_PORT` | `127.0.0.1` / `3306` |
| `DB_USER` / `DB_PASSWORD` | `root` / **required** |
| `DB_NAME` | `audio_story` |
| `TTS_CONCURRENCY` | `5` (clamped to `1..=10`, also sizes the MySQL pool) |
| `TTS_FALLBACK` / `TTS_FALLBACK_LANG` / `TTS_FALLBACK_MAX_CHARS` | `google` / voice language / `190` |
| `FFMPEG_PATH` | auto-detected on `PATH`; `start-local.ps1` exports the binary it finds so a background restart keeps it |
| `AUDIO_PAUSE_SECONDS` | `0.45` (safety net: pauses longer than this + 0.16 s are clamped to it, clamped to `0..=0.6`, `0` disables it) |
| `AUDIO_ROOT` | detected from the executable location |
| `AUDIO_BACKEND_WAIT_FOR_PORT` | retry `bind` 30 × 1 s while the port is still busy |
| `AUTO_AUDIO` | `prefetch` (builds the story being listened to); `off` builds nothing ahead |
| `AUTO_AUDIO_PREFETCH_CHAPTERS` | `10` = chapters kept ready ahead of the listener (plus two behind); `0` = the whole story |

On startup it creates `playback_settings` / `chapter_progress` if missing, adds
the newer `audio_chunks` / `chapter_audios` / `audios` columns, adds the `chapters.content_digest`
generated column, measures the size of stored audio that predates `audios.audio_bytes`, resets
interrupted `generating` rows, drops the chunk rows of chapters that already have their MP3, then
starts the prefetch loop (the story the listener opened or played, one chapter at a time). Runtime
logs go to `backend/logs/backend.log` (5 MB × 3 rotation).

## API

`GET/POST /api/stories`, `PUT/DELETE /api/stories/{id}`,
`GET /api/audio/{id}` (Range + ETag revalidation),
`POST /api/chapters`, `POST /api/chapters/bulk`,
`GET/PUT/DELETE /api/chapters/{id}`, `POST /api/chapters/{id}/audio-jobs`,
`GET /api/audio-jobs/{id}`, `GET/PUT /api/playback-state/{id}`,
`POST /api/import-chapter`, `POST /api/import-epub`,
`GET /api/runtime-info`, `GET /favicon.ico` and
`GET /.well-known/appspecific/com.chrome.devtools.json` (both 204), plus the SPA fallback that
serves `frontend/dist/index.html`.

Stored hashes: `SHA256(content)` for `chapter_audios`,
`SHA256("{voice}\n{content}\nmp3-measured-pacing-v5")` for `audios`, and
`SHA256(text\0replacement\0"0|1"\0"")` per chunk.

## Edge TTS notes

The free Edge endpoint issues **version 2** `Sec-MS-GEC` tokens (`"<16 hex>-<64 hex>"`,
obfuscated SHA-256 + CS64 digest) and expects the **full** voice name in the SSML
(`Microsoft Server Speech Text to Speech Voice (vi-VN, HoaiMyNeural)`); the short form
(`vi-VN-HoaiMyNeural`) silently returns no audio, and a version 1 token is rejected with HTTP 403.
`drm.rs` and `tts.rs` mirror `edge_tts` 7.x and a unit test compares generated tokens against
vectors produced by the Python package at fixed timestamps. When Microsoft bumps
`CHROMIUM_FULL_VERSION`, `SEC_MS_GEC_VERSION` in `tts.rs` has to follow.

The endpoint is also rate limited: under load, or for long texts, it opens the turn
(`turn.start`, `response`) and then drops the connection with zero audio. That is reported as
`NoAudio`, so the chunk is retried with the slower backoff (15 s, 30 s, 60 s) instead of failing
immediately.

## Google TTS fallback

Since December 2026 the endpoint also refuses **whole voices**: `vi-VN-HoaiMyNeural` and
`vi-VN-NamMinhNeural` (and `th-TH-PremwadeeNeural`) still appear in `voices/list`, the websocket
handshake succeeds, `turn.start` / `response` arrive, and then the connection is reset
(`os error 10054`) before the first audio frame — with the Rust client *and* with the reference
`edge_tts` Python package, while `en-US` voices keep working on the same machine.

To keep chapters readable, `google_tts.rs` reads the text through Google Translate
(`translate_tts`, no API key) whenever Edge refuses:

- text is cut only on natural boundaries, in this order: newline (`\n`, a hard break) → sentence end
  (`. ! ? …`, keeping runs like `...` and `?!`) → clause mark (`,` `;` `:`) → and only when a single
  clause is still longer than the limit, at the nearest space. A piece is never cut inside a word or
  a compound (`"washed" | "clean"` used to happen), and numbers like `3.5` or `12:30` stay intact. Pieces
  are `trim()`-ed, all whitespace is collapsed, so no `\n`/tab/double space ever reaches the `q=`
  parameter. Adjacent pieces are merged back up to `TTS_FALLBACK_MAX_CHARS` (190, the endpoint
  answers HTTP 400 above ~200) to keep the number of splices low, but a newline boundary never
  merges. Pieces are fetched 4 at a time;
- the pieces are joined by FFmpeg (`concat` filter) instead of gluing MP3 frames together: every
  Google response starts with ~90 ms of silence and ends with encoder padding, so a byte-level
  concatenation inserted a small pause at each splice (a 2 900-character chunk has ~15 of them).
  Each piece is trimmed to 50 ms of lead and 40 ms of tail silence, then **a pause is inserted by
  punctuation**: ≈0.45 s after `. ! ? …`, ≈0.15 s after `, ; :`, 0 s inside a clause. Google's own
  erratic 0.3–0.9 s gaps therefore no longer decide the rhythm, which is what keeps the reading
  even at 2× speed;
- `tts.rs` trips a breaker after `EDGE_FAILURE_THRESHOLD` (2) consecutive `NoAudio` results and
  skips Edge for `EDGE_COOLDOWN_SECS` (600 s), so a blocked voice no longer costs 3 retries per
  chunk. Once Edge serves audio again the breaker resets itself on the first success.

| Variable | Default |
| --- | --- |
| `TTS_FALLBACK` | `google` (set `off` to disable and fail instead) |
| `TTS_FALLBACK_LANG` | language of the configured voice (`vi`) |
| `TTS_FALLBACK_MAX_CHARS` | `190` (clamped to `60..=200`) |

`GET /api/runtime-info` → `ttsStats` exposes `fallbackEnabled`, `edgeBlocked` and `fallbackChunks`
so it is visible which engine produced the audio. Logs mark each chunk with `[google-tts] ok …`
versus `[edge-tts] ok …`. A socket that stops sending is dropped after 20 s
(`TTS_RECEIVE_TIMEOUT_SECS`) and immediately when the breaker trips, so one stuck chunk can no
longer hold a job.

## Assembly

Each chunk is trimmed (`silenceremove` at both ends via `areverse`), its pauses are shaped, and it
is encoded straight to MP3 24 kHz/mono/64 kbps without Xing or ID3 headers, then the chapter is
joined with a **stream copy** (`-c copy`), so the text only goes through one decode/encode cycle.
`[audio] Processed N chunks: …` logs the two phases.

Pause shaping matters for smoothness: both engines leave ~0.9 s of silence at every sentence end,
which made a chapter 26 % silence and sounded halting. For the Google path the joins already set
the pacing (~0.45 s between sentences, ~0.15 s after a comma); this `silenceremove` in stop mode is
the safety net for the rest — it clamps every pause longer than 0.61 s down to
`AUDIO_PAUSE_SECONDS` (default 0.45 s), i.e. it tames Edge's 0.9 s gaps while leaving the Google
rhythm untouched. Only silence is cut; speech samples are preserved. Measured on a
45 000-character chapter: 26 % → 21.3 % silence, no pause above 1.0 s, no clicks at the splices; at
2× speed the longest gap is 0.47 s and the shortest comma break 0.15 s.

`AUDIO_ASSEMBLY_VERSION` is part of the content hash, so bumping it
(`mp3-measured-pacing-v5`) makes every stored chapter regenerate on the next playback instead of
serving audio produced by the old chain.

