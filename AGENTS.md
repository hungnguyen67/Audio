# Project instructions

Keep changes small, direct, and focused on the request. Prefer the simplest solution that fits the existing code; avoid unnecessary abstractions, dependencies, and unrelated cleanup.

## Project structure

- `backend/` contains the Rust backend (Axum + sqlx + tokio): the HTTP API, the audio pipeline, the importers, and the schema history in `backend/migrations/`.
- `frontend/` contains the React application built with Vite. Follow the existing feature-oriented structure and Redux Toolkit patterns.
- `start-local.ps1` documents the supported local startup flow and service ports; it rebuilds the backend binary when the sources changed.

## Working in this repository

- Actively remove dead code, redundant abstractions, and unnecessary wrappers when modifying a file.
- Prefer built-in functions, standard libraries, and vectorized/native operations over manual loops for better performance and less code.
- Optimize time and memory complexity (avoid O(n²) loops, repeated I/O, or redundant parsing) while keeping logic concise.
- When refactoring or improving existing code, aim for fewer lines than the original implementation without sacrificing safety or edge-case checks.
- Read the relevant implementation and tests before changing behavior. Reuse existing helpers and conventions.
- Preserve existing API contracts, data formats, and user-facing behavior unless the request explicitly changes them.
- Keep error handling explicit; do not silently swallow failures or return success-shaped fallbacks.
- Add or update focused tests for behavior changes. Use the existing test framework and avoid unrelated test or formatting changes.
- Do not add dependencies unless the task requires them.
- Keep user-facing text consistent with the surrounding UI language and style.
- Before writing code, check whether existing helpers or standard-library features already solve the problem.
- If a safe, simple solution works, stop there; do not add unnecessary abstractions.

## Validation

- Backend tests: from `backend/`, run `cargo test` (add `%USERPROFILE%\mingw\w64devkit\bin` and the GNU toolchain `self-contained` folder to `PATH` first; `..\start-local.ps1 -CheckOnly` reports whether the release binary is stale).
- Backend release build: from `backend/`, run `cargo build --release`.
- Frontend production build: from `frontend/`, run `npm run build`.
- Run the smallest relevant check for the change and report any check that could not be run.

These are project-specific, lightweight guidelines inspired by Ponytail's minimalism; they are not a copy of Ponytail's upstream instruction files.
