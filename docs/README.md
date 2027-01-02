# Docs

The landing page is [`../README.md`](../README.md) — start there for requirements and the quick start.

| Page | What is in it |
| --- | --- |
| [features.md](features.md) | How the library, chapter list, player and composer behave |
| [pipeline.md](pipeline.md) | What happens between "queue this chapter" and a playable MP3 |
| [architecture.md](architecture.md) | Folder layout and the line between `entities`, `features`, `pages` and `shared` |
| [api.md](api.md) | Every route the binary answers |
| [configuration.md](configuration.md) | Environment variables and where the logs go |
| [data-model.md](data-model.md) | Tables, keys and the cache rules that follow from them |
| [design-notes.md](design-notes.md) | Visual rules the interface obeys, and what it refuses to ship |
| [troubleshooting.md](troubleshooting.md) | The failures that actually happen, with the fix |

The README carries one image, [`images/overview.png`](images/overview.png) — 1600 × 900, 1×: the live story page (chapter list, playing row, player rail) set into a typographic cover. There are no separate per-screen shots to keep in sync.

TTS internals — token algorithm, refused voices, pause measurements — are in [`../backend/README.md`](../backend/README.md).
