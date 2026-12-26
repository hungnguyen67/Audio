# Audio Story Studio

**A listening studio for long-form Vietnamese fiction — paste a story, get a narrated audiobook, resume exactly where you stopped.**

Audio Story Studio turns text into a chaptered audiobook. You bring the text (paste it, drop an `.epub`, or point at a chapter URL); the backend splits it into chapters, synthesises speech with neural TTS, shapes the pacing between sentences, and stores the result in MySQL so it only ever gets generated once. The React front end is a dark, keyboard-friendly listening room: a library of books, a paginated chapter table that shows how far you have listened, and a player rail that keeps your position, speed and volume across sessions.

<p align="center">
  <img alt="Rust" src="https://img.shields.io/badge/Rust-Axum%20%2B%20Tokio-dea584?logo=rust&logoColor=white">
  <img alt="React" src="https://img.shields.io/badge/React-19-61dafb?logo=react&logoColor=white">
  <img alt="Vite" src="https://img.shields.io/badge/Vite-7-646cff?logo=vite&logoColor=white">
  <img alt="MySQL" src="https://img.shields.io/badge/MySQL-8%2B-4479a1?logo=mysql&logoColor=white">
  <img alt="Edge TTS" src="https://img.shields.io/badge/Speech-Edge%20TTS%20%2B%20Google%20fallback-2f81f7">
</p>

<p align="center">
  <img src="docs/story.png" alt="Story page with the chapter table and the player rail" width="100%">
</p>

---

## Table of contents

- [What it does](#what-it-does)
- [Screenshots](#screenshots)
- [Features](#features)
- [How the audio pipeline works](#how-the-audio-pipeline-works)
- [Tech stack](#tech-stack)
- [Repository layout](#repository-layout)
- [Getting started](#getting-started)
- [Configuration](#configuration)
- [HTTP API](#http-api)
- [Data model](#data-model)
- [Design system](#design-system)
- [Troubleshooting](#troubleshooting)
- [Not in this build](#not-in-this-build)

---

## What it does

A single Rust binary owns everything: the HTTP API, the TTS workers, the FFmpeg assembly step, and the built front end. The browser never talks to a third party — no TTS key, no cloud storage, the audio lives as `LONGBLOB` rows in your own MySQL database.

It is built around one idea: **listening should be uninterrupted**. Audio is generated ahead of you by a background worker, cached by a content hash, and served with `Range` + `ETag`, so seeking is instant, re-opening a chapter is free, and the only thing that ever regenerates is text you actually edited.

## Screenshots

| Library | New story |
| --- | --- |
| ![Library](docs/library.png) | ![New story composer](docs/new-story.png) |

## Features

**Library**

- Card grid of stories with a generated single-hue cover, chapter count and audio readiness.
- Search across titles and slugs; filter chips for `All`, `Listening`, `With audio`; sort by *Recently updated*, *Title A–Z* or *Longest first*.
- Per-card menu (shared popover component) with *Play from start* and *Delete story*; deletion asks for confirmation and cascades to chapters and audio.
- Server-side list query returns chapter totals, audio-ready totals and a fingerprint in one round trip, so the grid reflects a running generation job without a manual refresh (polled every 8 s, paused while the tab is hidden).

**Chapters**

- Six chapters per page with a pagination bar; the page that holds the chapter you were listening to opens by itself and that row is highlighted.
- Every row carries its own state: `No audio yet`, `Generating`, `Audio ready`, `12% listened`, `Listened`. A 1 px line under the row shows listening progress; at 98 % the chapter latches to *Listened* and never drops back.
- Inline `Play` / `Pause` per row; the row currently held by the player is marked and toggles in place instead of reloading, so the seconds you just heard are not thrown away.

**Player**

- Persistent dock rail: cover, title, narrator, status, live waveform, elapsed/total, ±10 s, play/pause, voice, playback speed (1×–3×), volume with mute.
- The rail can be closed; closing it hides the rail *and* pauses playback, and a `Player` button in the top bar brings it back. Nothing plays while the rail is hidden.
- Resume is deliberate rather than accidental: a stored position is only reused when it is at least 5 s in and more than 10 s from the end — otherwise the chapter starts over.
- When a chapter finishes, the next one starts after 700 ms and the new position is saved, so closing the app mid-book resumes on the right episode.
- Source-change resilience: if the browser refuses a media URL (`NotSupportedError`), the player re-requests the audio once with a cache-busting marker instead of asking you to click again.

**Creating and importing**

- Composer with three sources — `Upload file` (`.epub` / `.txt`), `Paste text`, `From a link` — plus voice and generation-speed selection and a live plan (`characters · ~minutes · chapters`).
- Pasted or uploaded plain text becomes **episodes of about one hour of listening** (≈54 000 characters each). Cuts land on the nearest paragraph break, then a sentence end, then a word — never mid-word and never splitting a surrogate pair — and the episodes are titled `Episode 1`, `Episode 2`, … A whole novel therefore arrives as a list of listenable episodes instead of one 20-hour track.
- URL import understands the markup of four Vietnamese novel sites and extracts title, chapter body and next-chapter URL, so a whole book can be pulled chapter by chapter.
- EPUB import reads the OPF package, walks the **spine** in reading order and takes chapter titles from the TOC (falling back to the document heading), skipping the navigation document. Guarded at 2 000 archive entries and 100 MB uncompressed.
- Bulk chapter save is a single request, and the editor's existing-chapter list supports multi-select delete.
- Chapter editor: import panel, existing-chapter list with multi-select delete, and a content field for hand edits. **Editing text or changing voice invalidates the cached audio and re-queues generation.**

**Pipeline**

- Neural speech through the free Edge TTS websocket, with a Google Translate TTS fallback that keeps the app usable when a voice is refused server-side.
- Text is chunked on natural boundaries (new line → sentence end → clause → space, never inside a word or a number), retried with backoff, and cached per chunk.
- FFmpeg trims silence, normalises pauses to 0.45 s after a sentence and 0.15 s after a comma, and joins chunks with a stream copy — one decode/encode cycle per chapter.
- Output is MP3, 24 kHz mono, 64 kbps — small enough to stream over localhost instantly, even at 3×.

## How the audio pipeline works

```mermaid
flowchart LR
  UI["React app"] -->|"POST /api/chapters/:id/audio-jobs"| API["Axum API"]
  API --> ROW["chapter_audios: generating"]
  W["Background worker, 60 s loop"] --> ROW
  ROW --> EDGE{"Edge TTS"}
  EDGE -->|"no audio / voice blocked"| GOOGLE["Google Translate TTS"]
  EDGE --> FF["FFmpeg: trim, pause shaping, encode"]
  GOOGLE --> FF
  FF --> BLOB["audios.audio_data"]
  BLOB -->|"GET /api/audio/:id with Range + ETag"| UI
```

1. **Queue.** A chapter job writes `status='generating'` with a lease (30 min). The worker picks up stale or retryable rows every 60 s, retries failures after 3 min, and resets interrupted rows on startup, so a crash never leaves a chapter stuck.
2. **Chunk.** The text is normalised and cut on punctuation only. Each chunk is hashed (`text + replacement + flags`) and reused from `audio_chunks` when it already exists.
3. **Synthesise.** Edge TTS runs at `TTS_CONCURRENCY` (default 5) with retries at 15 / 30 / 60 s. After two consecutive `NoAudio` results the Edge breaker opens for 10 min and chunks go straight to the Google fallback; the first success closes it again.
4. **Assemble.** Chunks are trimmed at both ends, pauses are clamped to `AUDIO_PAUSE_SECONDS`, everything is encoded once, then chapters are joined with `-c copy`.
5. **Cache.** `SHA256("{voice}\n{content}\n{assembly_version}")` decides whether the stored MP3 is still valid. Bumping the assembly version — or editing text, or switching voice — makes the chapter regenerate on its next play instead of serving audio from an old chain.
6. **Serve.** `GET /api/audio/{id}` supports `Range` and conditional `ETag` requests, so seeking is a partial read and a repeat visit costs a 304.

Deep notes on the TTS clients (token algorithm, blocked voices, pause measurements) live in [`backend/README.md`](backend/README.md).

## Tech stack

| Layer | Choice |
| --- | --- |
| Front end | React 19, Vite 7, Redux Toolkit + React Redux, React Router 7, `lucide-react` icons, `react-hot-toast` |
| Back end | Rust 2021, Axum 0.7, Tokio, `sqlx` (MySQL, runtime queries), `tokio-tungstenite`, `reqwest`, `zip` |
| Database | MySQL 8+ (`utf8mb4`), audio stored as `LONGBLOB` |
| Media | FFmpeg (`silenceremove`, `concat`, MP3 encode) |
| Speech | Edge TTS (neural, `vi-VN-HoaiMyNeural`) with Google Translate TTS as fallback |
| Styling | Hand-written CSS layers, design tokens as custom properties, no UI framework |
| Build | `cargo build --release` (self-contained GNU-target binary), `npm run build` |

## Repository layout

```
Audio/
├── backend/                 Rust service: API, workers, importers, TTS, assembly
│   ├── migrations/          001_init.sql, 002_migration.sql
│   ├── src/                 api · jobs · import · tts · google_tts · audio · text · db …
│   └── README.md            backend deep dive (build toolchain, TTS notes)
├── frontend/                React app (Vite)
│   ├── public/              logo, favicon
│   └── src/
│       ├── app/             bootstrap, routes, design tokens + base CSS
│       ├── pages/           library · story · admin-stories
│       ├── widgets/         app-shell (sidebar, top bar) · player-rail · stories-table
│       ├── features/        audio-player · story-composer · chapter-editor · initial load
│       ├── entities/        story · chapter · playback (API + slices + thunks)
│       └── shared/          api client, hooks, and the shared UI layer
├── docs/                    screenshots used above
├── start-local.ps1          build-if-stale + run both services
└── README.md
```

The front end follows a feature-sliced layout: `entities` hold data access, `features` hold interaction, `pages` compose them, `shared/ui` holds the primitives every page reuses.

## Getting started

### Prerequisites

| Requirement | Notes |
| --- | --- |
| Windows 10/11 + PowerShell 7 | `start-local.ps1` is the supported launcher |
| Rust + `stable-x86_64-pc-windows-gnu` | Install through rustup; the repo pins the toolchain and target |
| w64devkit | Unpacked at `%USERPROFILE%\mingw\w64devkit`; needed for `as.exe` at link time |
| Node.js 20.19+ (or 22.12+) | Required by Vite 7 |
| MySQL 8.0+ | Local instance; the app stores audio blobs there |
| FFmpeg | On `PATH`, or set `FFMPEG_PATH` |

> Building on the GNU target is a one-time setup: `backend/README.md` explains the PATH, the `libgcc_eh.a` placeholder and the exact commands. Once built, `audio-story-backend.exe` is self-contained — no MSVC redistributable, no MinGW DLLs.

### 1. Database

```powershell
mysql -uroot -p < backend\migrations\001_init.sql
mysql -uroot -p < backend\migrations\002_migration.sql
```

`001` creates the schema, `002` brings audio tables and progress columns up to date. On startup the backend also adds any newer columns it needs and resets interrupted generation rows.

### 2. Backend

```powershell
cd backend
$env:PATH = "$env:USERPROFILE\mingw\w64devkit\bin;$env:USERPROFILE\.cargo\bin;$env:PATH"
cargo build --release
cargo test
```

### 3. Front end

```powershell
cd frontend
npm install
```

### 4. Run

```powershell
# from the repository root — rebuilds the backend when sources changed, then starts both
.\start-local.ps1

# options
.\start-local.ps1 -CheckOnly        # report whether the release binary is stale, start nothing
.\start-local.ps1 -RestartBackend    # stop the running backend and start a fresh one
.\start-local.ps1 -NoConsole         # hide the console windows (background use)
```

Open <http://127.0.0.1:50000>. In development Vite proxies `/api` to the backend; in production the same binary serves `frontend/dist`, so a single port is enough.

| Service | URL |
| --- | --- |
| Front end (Vite dev server) | `http://127.0.0.1:50000` |
| Backend API | `http://127.0.0.1:50001` |
| Served build (production mode) | `http://127.0.0.1:50001` |

## Configuration

Every setting is an environment variable with a working default.

| Variable | Default | Purpose |
| --- | --- | --- |
| `HOST` / `PORT` | `127.0.0.1` / `50001` | Bind address of the API |
| `DB_HOST` / `DB_PORT` | `127.0.0.1` / `3306` | MySQL location |
| `DB_USER` / `DB_PASSWORD` | `root` / `123456` | MySQL credentials |
| `DB_NAME` | `audio_story` | Database name |
| `TTS_CONCURRENCY` | `5` | Parallel chunk synthesis, clamped `1..=10`; also sizes the DB pool |
| `TTS_FALLBACK` | `google` | `off` fails instead of falling back |
| `TTS_FALLBACK_LANG` | voice language (`vi`) | Language used for the fallback engine |
| `TTS_FALLBACK_MAX_CHARS` | `190` | Largest piece sent to the fallback, clamped `60..=200` |
| `TTS_RECEIVE_TIMEOUT_SECS` | `20` | Drop a socket that stops sending |
| `AUDIO_PAUSE_SECONDS` | `0.45` | Longest pause kept between sentences, clamped `0..=0.6` |
| `FFMPEG_PATH` | auto-detect | Explicit FFmpeg binary |
| `AUDIO_ROOT` | next to the executable | Where generated files are written before being stored |
| `AUDIO_BACKEND_WAIT_FOR_PORT` | on | Retry `bind` 30 × 1 s while the port is still busy |

Logs are written to `backend/logs/backend.log` with 5 MB × 3 rotation.

## HTTP API

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/api/stories` | Story list with chapter counts, audio-ready counts and change fingerprint |
| `POST` | `/api/stories` | Create a story |
| `PUT` / `DELETE` | `/api/stories/{id}` | Rename / delete (cascades to chapters and audio) |
| `GET` | `/api/chapters/{id}` | Single chapter with content |
| `POST` | `/api/chapters` | Create or replace one chapter |
| `POST` | `/api/chapters/bulk` | Save many chapters in one request |
| `PUT` / `DELETE` | `/api/chapters/{id}` | Update / delete a chapter |
| `POST` | `/api/chapters/{id}/audio-jobs` | Queue speech generation for a chapter |
| `GET` | `/api/audio-jobs/{id}` | Job status for the polling UI |
| `GET` | `/api/audio/{id}` | Stream the MP3 (`Range`, `ETag`) |
| `GET` / `PUT` | `/api/playback-state/{id}` | Stored position per story |
| `POST` | `/api/import-chapter` | Scrape one chapter from a supported URL |
| `POST` | `/api/import-epub` | Parse an uploaded EPUB into chapters |
| `GET` | `/api/runtime-info` | Engine state: fallback enabled, Edge breaker, chunk counters |
| `GET` | `/favicon.ico`, `/.well-known/appspecific/com.chrome.devtools.json` | `204` no-content, keeps the console clean |

Anything else falls back to `frontend/dist/index.html` so client-side routes survive a refresh.

## Data model

| Table | Holds |
| --- | --- |
| `stories` | One row per book: title, description, timestamps |
| `chapters` | Ordered chapters (`story_id`, `chapter_number`, `title`, `content`) |
| `chapter_audios` | Per chapter + voice: `status` (`none`/`generating`/`ready`/`error`), content hash, `audio_id`, measured duration, generation rate |
| `audios` | The MP3 itself (`audio_data`), its hash and a short preview |
| `audio_chunks` | Cached chunk audio so unchanged text is never re-synthesised |
| `chapter_progress` | Listening position per chapter and the `listened` latch |
| `playback_settings` | Single row: last voice, playback rate, volume |

Audio is cached per chapter by hash: opening a chapter again costs one hash comparison and a `Range` read, and generation only runs again when the text, the voice, the generation rate or the assembly version changes. Two chapters with identical text are still generated separately — the cache is per chapter, not global. Tables from the earlier prototype (`story_progress`, `tts_blocklist`, `chapter_audios_legacy`, `douyin_*`) may still exist in an upgraded database; the current code does not read them.

## Design system

- **Dark only, English only.** The product has no light theme and no locale switch; every string ships in the UI copy.
- **Tokens, not magic numbers.** Colour, spacing, radii, type and motion live in `app/styles/tokens.css`; one radius scale (`--r-sm` 6 / `--r` 8 / `--r-md` 10 / `--r-lg` 16) keeps square controls square and round controls round.
- **Shared UI layer** in `frontend/src/shared/ui`:
  - `ActionButton` + `action.css` — one action control; height, side padding, minimum width, radius and font size are five custom properties, and `size`/`outline`/`mono`/`pill`/`square`/`on` are modifiers, so a row button and a transport step cannot drift apart.
  - `Segmented` — the strip of exclusive tabs used by the composer and the import panel, sized by `md` / `sm`.
  - `PopoverMenu`, `MenuItem`, `MenuSeparator` + `placeBox()` — one implementation of "open a panel under a trigger, flip it when it would fall off the bottom, close on outside press, Escape, scroll or resize", shared by the card menu and by `Select`.
  - `Select`, `Pagination`, `ConfirmDialog`, `ModalChrome`, `PageHero`, `Toast` — the rest of the primitives.
- **Motion stays out of the way**: 120 ms state transitions, no scaling play button, no focus glow on the transport.

## Troubleshooting

| Symptom | Cause and fix |
| --- | --- |
| `bind` error on 50001 | Another instance is running: `Stop-Process -Name audio-story-backend -Force`, then `.\.start-local.ps1 -RestartBackend` |
| Chapter sits on `Generating` | The worker picks it up again within 60 s; check `backend/logs/backend.log` for `NoAudio`, and whether Edge is currently refusing the voice |
| Audio is generated but silent | Some voices are refused server-side; confirm `TTS_FALLBACK=google` and that `FFMPEG_PATH` resolves |
| `cargo build` cannot find `as.exe` | w64devkit is not on `PATH` for the shell you are building in |
| `Permission denied` while rebuilding | The running backend exe locks `target\`: stop the process first |
| Empty listener page, API calls fail | Backend not up yet, or `DB_*` credentials wrong — the API returns a JSON `message` that the UI shows |
| Chapter re-generates after an edit | Expected: content hash changed. Editing text or switching voice invalidates the stored MP3 |

## Not in this build

Deliberately absent, and removed rather than hidden: cover editing, audio download/merge, and a Settings page (the sidebar entry is a placeholder). Playback state, volume and speed persist locally and in MySQL instead of through a settings screen.

There is no open-source license file yet — treat the code as private until one is added.
