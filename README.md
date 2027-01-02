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

![Audio Story — text in, audiobook out](docs/images/overview.png)

## Quick start

Nothing here is tied to one machine: the database password, the toolchain, FFmpeg and the MySQL
client are discovered at run time, and the backend refuses to start until `DB_PASSWORD` is set — no
credential is baked into the code.

| Need                                  | Notes                                                                                                 |
| ------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| Windows 10/11 + PowerShell 7          | `start-local.ps1` is the supported launcher                                                           |
| Rust (`stable-x86_64-pc-windows-gnu`) | `rustup toolchain install stable-x86_64-pc-windows-gnu`; see [`backend/README.md`](backend/README.md) |
| MinGW-w64 linker                      | Only when `gcc` is not already on `PATH`: unzip w64devkit, then point `MINGW_DIR` at it               |
| Node.js 20.19+ (or 22.12+)            | Required by Vite 7                                                                                    |
| MySQL 8.0+                            | Local instance, `utf8mb4`; audio is stored in it                                                      |
| FFmpeg                                | `start-local.ps1` finds it and exports `FFMPEG_PATH`                                                  |

```powershell
Copy-Item .env.example .env
.\start-local.ps1
```

The launcher reads `.env`, creates the database and its tables, runs `npm ci` and `npm run build`
when they are still missing, rebuilds the backend when its sources are newer, then starts both
servers.

Open <http://127.0.0.1:50001>. The binary serves `frontend/dist` itself, so one port is enough; the launcher also runs `npm run dev` on 50000 for a hot-reloading copy that proxies `/api` to 50001.

| Flag                             | Does                                                           |
| -------------------------------- | -------------------------------------------------------------- |
| `-CheckOnly`                     | Report what is missing or stale, start nothing                 |
| `-RestartBackend`                | Stop the running backend, then start a fresh one               |
| `-NoConsole`                     | Hide the console windows (background use)                      |
| `-BackendPort` / `-FrontendPort` | Move the API (default 50001) or the dev server (default 50000) |

## Docs

| Page                                       | What is in it                                                          |
| ------------------------------------------ | ---------------------------------------------------------------------- |
| [Features](docs/features.md)               | Library, chapter list, player, composer — how each one behaves         |
| [Audio pipeline](docs/pipeline.md)         | Queue → chunk → speak → shape → assemble → serve                       |
| [Architecture](docs/architecture.md)       | Repository layout, module boundaries, what is deliberately absent      |
| [HTTP API](docs/api.md)                    | Endpoints and the static fallback                                      |
| [Configuration](docs/configuration.md)     | Environment variables, defaults, log rotation                          |
| [Data model](docs/data-model.md)           | The seven tables and what the audio cache guarantees                   |
| [Design notes](docs/design-notes.md)       | Dark-only rules, tokens, primitives, motion, what is not in this build |
| [Troubleshooting](docs/troubleshooting.md) | Symptom → cause → fix                                                  |

There is no licence file yet — treat the code as private until one is added.
