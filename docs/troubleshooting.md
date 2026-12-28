# Troubleshooting

← [Back to the README](../README.md)

| Symptom | Cause and fix |
| --- | --- |
| `FFmpeg is required to join the audio chunks. Install FFmpeg or configure FFMPEG_PATH.` | FFmpeg missing or not found: install it, set `FFMPEG_PATH`, or launch through `start-local.ps1`, which resolves it |
| `bind` error on 50001 | Another instance is running: `Stop-Process -Name audio-story-backend -Force`, then `.\start-local.ps1 -RestartBackend` |
| Chapter stuck on `Generating` | The worker retries within 60 s and again after 3 min; `backend/logs/backend.log` says whether Edge refused the voice |
| Audio generated but silent | Confirm `FFMPEG_PATH` resolves and check the log for the Google fallback taking over |
| `cargo build` cannot find `as.exe` | w64devkit is not on `PATH` for the shell you are building in |
| `os error 32` / `Permission denied` while rebuilding | The running backend locks `target\`: stop the process first |
| Library empty, API calls fail | Backend not up, or `DB_*` wrong — the API returns a JSON `message` the UI shows |
| Deleting a story takes seconds | Expected: the request removes that story's generated audio (`LONGBLOB`), not just its rows — see [data-model.md](data-model.md) |
