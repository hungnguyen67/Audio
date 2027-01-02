# Troubleshooting

← [Back to the README](../README.md)

| Symptom | Cause and fix |
| --- | --- |
| `FFmpeg is required to join the audio chunks. Install FFmpeg or configure FFMPEG_PATH.` | FFmpeg missing or not found: install it, set `FFMPEG_PATH`, or launch through `start-local.ps1`, which resolves it |
| `DB_PASSWORD is not set` | `Copy-Item .env.example .env`, fill in the MySQL password, then start again; the password is never shipped with the code |
| `Could not connect to MySQL … (db …)` | Wrong `DB_*` in `.env`, or the database does not exist yet. The launcher creates it from `backend/migrations/001_init.sql` when the `mysql` client is reachable — otherwise run `mysql -e "CREATE DATABASE audio_story …"` and pipe the migration into it |
| `MySQL is not listening on 127.0.0.1:3306` | The server is not running: start the `MySQL94` service from an elevated PowerShell (`net start MySQL94`) or services.msc. If the service starts and stops again within seconds, `my.ini` is unreadable by `mysqld` — a saved-back file often gains a UTF-8 BOM, and mysqld rejects it as `Found option without preceding group … at line 1`. Strip the BOM (`[IO.File]::WriteAllBytes($ini, [IO.File]::ReadAllBytes($ini)[3..((Get-Item $ini).Length - 1)])`) and start the service again |
| `bind` error on 50001 | Another instance is running: `Stop-Process -Name audio-story-backend -Force`, then `.\start-local.ps1 -RestartBackend` |
| Chapter stuck on `Generating` | The 30 min lease expires and the row is retried; a failed chapter retries after 3 min. `backend/logs/backend.log` says whether Edge refused the voice |
| Deleting a story is slow | Chunks of finished chapters should already be gone: `SELECT COUNT(*) FROM audio_chunks` should stay near zero on an idle library. Rows left by an older build are dropped on the next backend start |
| Audio generated but silent | Confirm `FFMPEG_PATH` resolves and check the log for the Google fallback taking over |
| `cargo build` cannot find `as.exe` | No MinGW linker on `PATH`: unzip w64devkit and set `MINGW_DIR` to it, then let the launcher build |
| `os error 32` / `Permission denied` while rebuilding | The running backend locks `target\`: stop the process first |
| Library empty, API calls fail | Backend not up, or `DB_*` wrong — the API returns a JSON `message` the UI shows |
| Deleting a story takes seconds | Expected: the request removes that story's generated audio (`LONGBLOB`), not just its rows — see [data-model.md](data-model.md) |
