# Architecture

← [Back to the README](../README.md)

```
Audio/
├── backend/          Rust service: API, worker, import, TTS clients, FFmpeg assembly
│   ├── migrations/   001_init.sql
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
├── docs/             this documentation and the README screenshots
├── start-local.ps1   build-if-stale + run
└── README.md
```

`entities` hold data access, `features` hold interaction, `pages` compose them, `shared/ui` holds the primitives every page reuses. There is no Redux, no React Router and no icon package: `app/router.jsx` is 83 lines, the store is a React context in `entities/story/Provider.jsx`, and the five icons are drawn by hand in `shared/ui/icons.jsx`.

## Backend in one line each

| Module | Owns |
| --- | --- |
| `api.rs` | Routing, request validation, JSON shapes |
| `jobs.rs` | Job registry, worker, prefetch window around the listener, stale/retry handling |
| `audio.rs` | FFmpeg calls: trim, pause clamp, join, encode, probe |
| `tts.rs` | Edge TTS websocket client and chunk orchestration |
| `google_tts.rs` | The fallback reader and its chunk-size limit |
| `drm.rs` | Edge TTS DRM token generation |
| `import.rs` | `.txt` / `.epub` → chapter text, OPF spine order |
| `html.rs` | The small HTML parser EPUB content goes through |
| `text.rs` | Sentence/punctuation splitting and word limits |
| `db.rs` | Pool, `ensure_schema`, column/index upgrades |
| `config.rs` | Environment variables and defaults |

The state is one `Arc<AppState>`: the pool, the config, the job registry and the TTS breaker. Nothing else is shared between requests, which is what lets the worker and the HTTP handlers stay in one binary.
