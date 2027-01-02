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

The README ships without screenshots: the interface changes faster than a PNG survives, so every page is described in text under [`features.md`](features.md) instead.

TTS internals — token algorithm, refused voices, pause measurements — are in [`../backend/README.md`](../backend/README.md).
