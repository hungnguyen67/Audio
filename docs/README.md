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

The README carries one image, [`images/overview.png`](images/overview.png) — 1600 × 600, 28 KB, shown at full column width (≈ 880 × 330) with no `width` attribute: a typographic banner, mark centred above "Text in. / Audiobook out." set at 148 px with the word *out.* in the accent, and a single dim mono line of specs along the bottom. No screenshot, no sample data, so it cannot go stale when the interface changes.

TTS internals — token algorithm, refused voices, pause measurements — are in [`../backend/README.md`](../backend/README.md).
