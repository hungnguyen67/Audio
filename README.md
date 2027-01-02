# Audio Story Studio

**Paste a Vietnamese story. Get numbered chapters, spoken once, cached in your own MySQL, resumed exactly where you stopped.**

<p align="center">
  <img alt="Rust" src="https://img.shields.io/badge/Rust-Axum%20%2B%20Tokio-dea584?logo=rust&logoColor=white">
  <img alt="React" src="https://img.shields.io/badge/React-19-61dafb?logo=react&logoColor=white">
  <img alt="Vite" src="https://img.shields.io/badge/Vite-7-646cff?logo=vite&logoColor=white">
  <img alt="MySQL" src="https://img.shields.io/badge/MySQL-8%2B-4479a1?logo=mysql&logoColor=white">
  <img alt="Speech" src="https://img.shields.io/badge/Speech-Edge%20TTS%20%2B%20Google%20fallback-2f81f7">
</p>

<p align="center">
  <img src="docs/images/overview.png" width="720" alt="Audio Story — text in, audiobook out">
</p>

## What it does

- **Speak once.** Edge TTS reads each chapter, Google TTS covers a silent failure, and a content hash decides whether a chapter is ever rendered twice.
- **Keep the bytes.** The MP3s are `LONGBLOB` rows in your MySQL, beside the text that produced them — no folder of files to back up.
- **Resume anywhere.** Where you stopped is stored per story and your speed is remembered, so reopening the app lands you mid-chapter at 1×–3×.

One Rust binary owns the whole loop — the UI, the HTTP API, the TTS workers, the FFmpeg assembly and the built front end. The browser never talks to a third party.

## Quick start

| Need | Notes |
| --- | --- |
| Windows 10/11 + PowerShell 7 | `start-local.ps1` is the supported launcher |
| Rust, `stable-x86_64-pc-windows-gnu` | `rustup toolchain install stable-x86_64-pc-windows-gnu`; see [`backend/README.md`](backend/README.md) |
| MinGW-w64 linker | Only when `gcc` is not on `PATH`: unzip w64devkit, point `MINGW_DIR` at it |
| Node.js 20.19+ or 22.12+ | Required by Vite 7 |
| MySQL 8.0+ | Local instance, `utf8mb4`; the audio lives in it |
| FFmpeg | `start-local.ps1` finds it and exports `FFMPEG_PATH` |

```powershell
Copy-Item .env.example .env    # set DB_PASSWORD
.\start-local.ps1
```

Open <http://127.0.0.1:50001>. Nothing is tied to one machine: the password, toolchain, FFmpeg and the MySQL client are discovered at run time, and the backend refuses to start until `DB_PASSWORD` is set — no credential is baked into the code.

The launcher creates the database and tables, installs and builds the front end when it is missing, rebuilds the backend when its sources are newer, then serves everything on **one port**. `npm run dev` on 50000 is a hot-reloading copy that proxies `/api` to 50001.

| Flag | Does |
| --- | --- |
| `-CheckOnly` | Report what is missing or stale, start nothing |
| `-RestartBackend` | Stop the running backend, then start a fresh one |
| `-NoConsole` | Hide the console windows (background use) |
| `-BackendPort` / `-FrontendPort` | Move the API (default 50001) or the dev server (default 50000) |

## Docs

| Page | What is in it |
| --- | --- |
| [Features](docs/features.md) | Library, chapter list, player, composer — how each one behaves |
| [Audio pipeline](docs/pipeline.md) | Queue → chunk → speak → shape → assemble → serve |
| [Architecture](docs/architecture.md) | Repository layout, module boundaries, what is deliberately absent |
| [HTTP API](docs/api.md) | Endpoints and the static fallback |
| [Configuration](docs/configuration.md) | Environment variables, defaults, log rotation |
| [Data model](docs/data-model.md) | The seven tables and what the audio cache guarantees |
| [Design notes](docs/design-notes.md) | Dark-only rules, tokens, primitives, motion, what is not in this build |
| [Troubleshooting](docs/troubleshooting.md) | Symptom → cause → fix |

There is no licence file yet — treat the code as private until one is added.
