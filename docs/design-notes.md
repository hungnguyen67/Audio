# Design notes

← [Back to the README](../README.md)

- **Dark only, English only.** No light theme, no locale switch, no settings screen.
- **Tokens, not magic numbers.** Colour, spacing, radii, type and motion live in `app/styles/tokens.css`; one radius scale keeps square controls square and the play button round.
- **One primitive per idea** in `frontend/src/shared/ui`: `ActionButton`, `Segmented`, `Select`, `Slider`, `FormField`, `PopoverMenu` + `placeBox()`, `Pagination`, `ConfirmDialog`, `ModalChrome`, `Toast`.
- **Motion stays out of the way**: 120 ms state transitions, no scaling play button, no focus glow on the transport.

## Not in this build

Deliberately absent, and removed rather than left half-working: cover editing, audio download/merge, a Voices screen, and a Settings page. Two choices are load-bearing, not gaps: **the chapter row itself is the play button** (no per-row dial), and **voice lives in the composer**, so the rail holds only speed and volume.

No licence file yet — treat the code as private until one is added.
