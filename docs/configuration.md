# Configuration

← [Back to the README](../README.md)

Environment variables with working defaults; anything not listed is a constant in `backend/src/config.rs`.

| Variable | Default | Purpose |
| --- | --- | --- |
| `HOST` / `PORT` | `127.0.0.1` / `50001` | Bind address of the API |
| `DB_HOST` / `DB_PORT` | `127.0.0.1` / `3306` | MySQL location |
| `DB_USER` / `DB_PASSWORD` | `root` / — | MySQL credentials; `DB_PASSWORD` is required and has no default, so the binary stops with instructions instead of falling back to somebody else's password |
| `DB_NAME` | `audio_story` | Database name |
| `TTS_CONCURRENCY` | `5` | Parallel chunks, clamped `1..=10`; also sizes the DB pool |
| `AUDIO_PAUSE_SECONDS` | `0.75` | Longest pause kept between sentences, clamped `0.1..=1.5` |
| `FFMPEG_PATH` | auto-detect | Explicit FFmpeg binary; required for assembly |
| `AUDIO_ROOT` | next to the executable | Project root to assume: `frontend/dist` and `backend/logs` are looked up under it |
| `AUDIO_BACKEND_WAIT_FOR_PORT` | off | `1` retries `bind` 30 × 1 s while the port is still busy |
| `AUTO_AUDIO` | `prefetch` | `off` builds nothing ahead of playback; `prefetch` builds the story being listened to so the click is instant |
| `AUTO_AUDIO_PREFETCH_CHAPTERS` | `10` | How many chapters *ahead of* the listener are built (`0..=200`; two behind are always kept for a step back); `0` means the whole story; ignored when `AUTO_AUDIO=off` |

Logs go to `backend/logs/backend.log`, rotated at 5 MB × 3.

`.env` in the repository root (or `backend/.env`, or plain environment variables) is read by the launcher, which imports it before starting anything; only `.env.example` ships in the repository, so a clone keeps its own credentials out of git. The launcher also exports `FFMPEG_PATH` and creates the database named by `DB_NAME` with `backend/migrations/001_init.sql`, so a normal `.\start-local.ps1` needs no variables set by hand.
