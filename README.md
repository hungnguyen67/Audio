# Audio Story Studio

**Paste a Vietnamese story, get a chaptered audiobook, resume exactly where you stopped.**

One Rust binary owns the whole loop: the HTTP API, the TTS workers, the FFmpeg assembly and the built front end. The browser never talks to a third party — the MP3s live as `LONGBLOB` rows in your own MySQL database, and each chapter is synthesised once and cached by content hash.

<p align="center">
  <img alt="Rust" src="https://img.shields.io/badge/Rust-Axum%20%2B%20Tokio-dea584?logo=rust&logoColor=white">
  <img alt="React" src="https://img.shields.io/badge/React-19-61dafb?logo=react&logoColor=white">
  <img alt="Vite" src="https://img.shields.io/badge/Vite-7-646cff?logo=vite&logoColor=white">
  <img alt="MySQL" src="https://img.shields.io/badge/MySQL-8%2B-4479a1?logo=mysql&logoColor=white">
  <img alt="Speech" src="https://img.shields.io/badge/Speech-Edge%20TTS%20%2B%20Google%20fallback-2f81f7">
</p>

![Story page: chapter list on the left, player rail on the right](docs/story.png)

## Quick start

| Need | Notes |
| --- | --- |
| Windows 10/11 + PowerShell 7 | `start-local.ps1` is the supported launcher |
| Rust, `stable-x86_64-pc-windows-gnu` | See [`backend/README.md`](backend/README.md) for the GNU target setup |
| w64devkit | Unpacked at `%USERPROFILE%\mingw\w64devkit`; provides `as.exe` at link time |
| Node.js 20.19+ (or 22.12+) | Required by Vite 7 |
| MySQL 8.0+ | Local instance, `utf8mb4`; audio is stored in it |
| FFmpeg | No PATH work needed: `start-local.ps1` finds it and exports `FFMPEG_PATH` |

```powershell
mysql -uroot -p < backend\migrations\001_init.sql
mysql -uroot -p < backend\migrations\002_migration.sql

cd frontend; npm install; npm run build; cd ..

.\start-local.ps1          # rebuild the backend if sources changed, then run it
```

Open <http://127.0.0.1:50001>. The binary serves `frontend/dist` itself, so one port is enough; `npm run dev` in `frontend/` adds a hot-reloading server on 50000 that proxies `/api` to 50001.

| Flag | Does |
| --- | --- |
| `-CheckOnly` | Report whether the release binary is stale, start nothing |
| `-RestartBackend` | Stop the running backend, then start a fresh one |
| `-NoConsole` | Hide the console windows (background use) |

## Screens

| Library | New story |
| --- | --- |
| ![Library](docs/library.png) | ![Composer](docs/new-story.png) |

## What it does

**Library**

- Card grid, three wide on a 1440 px window — four once the player rail is put away — collapsing to an auto-fill grid on smaller screens. Each card draws a single-hue cover from its shelf position and carries the chapter count, audio readiness, and its slug.
- Search across titles and slugs, `/` focuses the field. There is no filter bar and no sort control: the server's recency order stands, with the story in the rail pinned on top and marked *Listening*.
- The card menu holds *Play from start* and *Delete story*; deleting asks once and takes the chapters and their audio with it.

**Chapter list**

- Six chapters per page. Opening a story lands on the page holding your bookmark, and that row carries the accent on its number. The pager follows the audio: a chapter that starts on another page turns the list to *Page 2 of 3*, and flipping pages by hand afterwards is left alone.
- **The whole row is the transport** — no per-row button. Clicking a row plays it; clicking the row already on air pauses it in place, so the seconds since the last save are not thrown away.
- The chapter on air swaps its number for a level meter and a faint accent wash; the title stays white. Status runs `No audio yet` → `Generating audio` → `Audio ready` → `42% listened` → `Listened`, and *Listened* latches at 98 %.
- While a chapter is still generating, the list re-reads itself every 8 s (paused in a hidden tab) so a finished chapter appears on its own.

**Player**

- 320 px rail as a page of type, no cover and no frames: a chapter line (`Episode 1`, one accent dash), the story title at 23 px, `Hoai My · Vietnamese · 52:53`, a hairline, then the state line (`Playing · 1 chapter`), the live waveform with elapsed/total and −10 s / play / +10 s, and two sliders that spell out their range (`1x … 3x`, `0 … 100`) with the value in the caption.
- **Speed is a range slider, 1×–3× in 0.05 steps**; **Volume is a 0–100 slider** whose caption doubles as the mute toggle. Both are remembered across sessions.
- Closing the rail also pauses playback and the choice survives a reload; the top bar's player button — or pressing play anywhere — brings it back.
- A saved position is only reused when it is at least 5 s in and more than 10 s from the end; anything else starts the chapter over. When a chapter ends, the next one starts after 700 ms.
- If the browser refuses a media URL (`NotSupportedError`), the player re-requests it once with a fresh marker instead of asking for a second click.

**Composer and import**

- New story opens as a two-column sheet: the text on the left, *Voice* and *Generate at* on the right. It takes **pasted text** or an **`.txt` / `.epub` file**, generates at `1×`, `0.9×`, `1.15×` or `1.3×`, and shows a live plan of what will be read.
- Text is split into **episodes of about one hour of listening** (≈54 000 characters). Cuts land on a paragraph break, then a sentence end, then a word — never mid-word — and the episodes are titled `Episode 1`, `Episode 2`, …
- EPUB text is read through the OPF spine in reading order (nav document skipped, title taken from the TOC), then split into the same hour-long episodes. Uploads stop at 50 MB.
- The chapter editor adds a chapter, imports files, and lists existing chapters with multi-select delete. **Editing the text or changing the voice invalidates the cached audio** and queues generation again.

## How the audio gets made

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

TTS internals (token algorithm, refused voices, pause measurements) are documented in [`backend/README.md`](backend/README.md).

## Repository layout

```
Audio/
├── backend/          Rust service: API, worker, import, TTS clients, FFmpeg assembly
│   ├── migrations/   001_init.sql, 002_migration.sql
│   ├── src/          api · jobs · audio · tts · google_tts · drm · import · html · text · db · config
│   └── README.md     build toolchain and TTS notes
├── frontend/         React app (Vite), hand-written CSS, no UI framework
│   └── src/
│       ├── app/      bootstrap, hand-rolled router (router.jsx, App.jsx), styles + tokens
│       ├── pages/    library · story
│       ├── widgets/  app-shell (sidebar, top bar) · player-rail
│       ├── features/ audio-player · story-composer · chapter-editor · stories-initial-load
│       ├── entities/ story (context store) · chapter · playback
│       └── shared/   api client, lib helpers, ui primitives, icons
├── docs/             screenshots used above
├── start-local.ps1   build-if-stale + run
└── README.md
```

`entities` hold data access, `features` hold interaction, `pages` compose them, `shared/ui` holds the primitives every page reuses. There is no Redux, no React Router and no icon package: `app/router.jsx` is 83 lines, the store is a React context in `entities/story/Provider.jsx`, and the five icons are drawn by hand in `shared/ui/icons.jsx`.

## Configuration

Environment variables with working defaults; anything not listed is a constant in `backend/src/config.rs`.

| Variable | Default | Purpose |
| --- | --- | --- |
| `HOST` / `PORT` | `127.0.0.1` / `50001` | Bind address of the API |
| `DB_HOST` / `DB_PORT` | `127.0.0.1` / `3306` | MySQL location |
| `DB_USER` / `DB_PASSWORD` | `root` / `123456` | MySQL credentials |
| `DB_NAME` | `audio_story` | Database name |
| `TTS_CONCURRENCY` | `5` | Parallel chunks, clamped `1..=10`; also sizes the DB pool |
| `AUDIO_PAUSE_SECONDS` | `0.75` | Longest pause kept between sentences, clamped `0.1..=1.5` |
| `FFMPEG_PATH` | auto-detect | Explicit FFmpeg binary; required for assembly |
| `AUDIO_ROOT` | next to the executable | Project root to assume: `frontend/dist` and `backend/logs` are looked up under it |
| `AUDIO_BACKEND_WAIT_FOR_PORT` | off | `1` retries `bind` 30 × 1 s while the port is still busy |

Logs go to `backend/logs/backend.log`, rotated at 5 MB × 3.

## HTTP API

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` / `POST` | `/api/stories` | List with chapter and audio counts; create |
| `PUT` / `DELETE` | `/api/stories/{id}` | Rename / delete (cascades to chapters and audio) |
| `GET` / `PUT` / `DELETE` | `/api/chapters/{id}` | One chapter with its content |
| `POST` | `/api/chapters` | Create or replace one chapter |
| `POST` | `/api/chapters/bulk` | Save many chapters in one request |
| `POST` | `/api/chapters/{id}/audio-jobs` | Queue speech for a chapter |
| `GET` | `/api/audio-jobs/{id}` | Job status for the polling UI |
| `GET` | `/api/audio/{id}` | Stream the MP3 (`Range`, `ETag`) |
| `GET` / `PUT` | `/api/playback-state/{id}` | Stored position for a chapter |
| `POST` | `/api/import-epub` | Parse an uploaded EPUB into text chapters |
| `GET` | `/api/runtime-info` | Edge breaker state, fallback state, chunk counters |

Anything else falls back to `frontend/dist/index.html`, so client routes survive a refresh.

## Data model

| Table | Holds |
| --- | --- |
| `stories` | One row per book: title, description, timestamps |
| `chapters` | Ordered chapters (`story_id`, `chapter_number`, `title`, `content`) |
| `chapter_audios` | Per chapter + voice: status, content hash, `audio_id`, measured duration, generation rate |
| `audios` | The MP3 itself (`audio_data`) and its hash |
| `audio_chunks` | Cached chunk audio, so unchanged text is never spoken twice |
| `chapter_progress` | Position per chapter and the `listened` latch |
| `playback_settings` | Single row: last voice, playback rate, volume |

The cache is per chapter, not global: two chapters with identical text are still generated separately. Tables from earlier prototypes (`story_progress`, `tts_blocklist`, `chapter_audios_legacy`, `douyin_*`) may survive in an upgraded database; the current code ignores them.

## Design notes

- **Dark only, English only.** No light theme, no locale switch, no settings screen.
- **Tokens, not magic numbers.** Colour, spacing, radii, type and motion live in `app/styles/tokens.css`; one radius scale keeps square controls square and the play button round.
- **One primitive per idea** in `frontend/src/shared/ui`: `ActionButton`, `Segmented`, `Select`, `Slider`, `FormField`, `PopoverMenu` + `placeBox()`, `Pagination`, `ConfirmDialog`, `ModalChrome`, `Toast`.
- **Motion stays out of the way**: 120 ms state transitions, no scaling play button, no focus glow on the transport.

## Troubleshooting

| Symptom | Cause and fix |
| --- | --- |
| `FFmpeg is required to join the audio chunks. Install FFmpeg or configure FFMPEG_PATH.` | FFmpeg missing or not found: install it, set `FFMPEG_PATH`, or launch through `start-local.ps1`, which resolves it |
| `bind` error on 50001 | Another instance is running: `Stop-Process -Name audio-story-backend -Force`, then `.\start-local.ps1 -RestartBackend` |
| Chapter stuck on `Generating` | The worker retries within 60 s and again after 3 min; `backend/logs/backend.log` says whether Edge refused the voice |
| Audio generated but silent | Confirm `FFMPEG_PATH` resolves and check the log for the Google fallback taking over |
| `cargo build` cannot find `as.exe` | w64devkit is not on `PATH` for the shell you are building in |
| `os error 32` / `Permission denied` while rebuilding | The running backend locks `target\`: stop the process first |
| Library empty, API calls fail | Backend not up, or `DB_*` wrong — the API returns a JSON `message` the UI shows |

## Not in this build

Deliberately absent, and removed rather than left half-working: cover editing, audio download/merge, and a Settings page. Two choices are load-bearing, not gaps: **the chapter row itself is the play button** (no per-row dial), and **voice lives in the composer**, so the rail holds only speed and volume.

There is no licence file yet — treat the code as private until one is added.
