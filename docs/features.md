# Features

What the interface does, screen by screen. The visual rules behind it are in [design-notes.md](design-notes.md).

← [Back to the README](../README.md)

## Library

- Card grid, three wide on a 1440 px window — four once the player rail is put away — collapsing to an auto-fill grid on smaller screens. Each card draws a single-hue cover from its shelf position and carries the chapter count, audio readiness, and its slug.
- Search across titles and slugs, `/` focuses the field. There is no filter bar and no sort control: the server's recency order stands, with the story in the rail pinned on top and marked *Listening*.
- The card menu holds *Play from start* and *Delete story*; deleting asks once and takes the chapters and their audio with it.

## Chapter list

- Above the list, a **`Currently listening`** block names the episode that is half heard: the bookmark, or — in a browser that never played it — the chapter the server says has a position. It sits on a raised surface with a hairline of the accent, carries the percent, the minutes left and a two-pixel progress line, and the whole block resumes that chapter. Once the bookmark chapter is finished it turns into **`Up next`** on the next unheard one, so the block always names the chapter the next press is for.
- Six chapters per page. Opening a story lands on the page holding the chapter the block above names, and that row is filled with a light band of the accent, its number and its status label in the accent and its status dot the accent too, so the half-heard chapter is the only row you can pick out without reading it. The pager follows the audio: a chapter that starts on another page turns the list to *Page 2 of 3*, and flipping pages by hand afterwards is left alone.
- **The whole row is the transport** — no per-row button. Clicking a row plays it; clicking the row already on air pauses it in place, so the seconds since the last save are not thrown away.
- The chapter on air swaps its number for a level meter and a faint accent wash; the title stays white. Status runs `No audio yet` → `Generating audio` → `Audio ready` → `42% listened` → `Listened`, and *Listened* latches at 98 %.
- `Audio ready` is literal: it only appears when a finished file exists for the reading speed currently selected. Speed on the player is a stretch applied while listening, so moving it never invalidates a chapter; changing the reading speed in the composer does, and the rows say `No audio yet` again until the server catches up.
- While a chapter is still generating, the list re-reads itself every 8 s (paused in a hidden tab) so a finished chapter appears on its own.

## Player

- 320 px rail as a page of type, no cover and no frames: a chapter line (`Episode 1`, one accent dash), the story title at 23 px, `Hoai My · Vietnamese · 52:53`, a hairline, then the state line (`Playing · 1 chapter`), the live waveform with elapsed/total and −10 s / play / +10 s, and two sliders that spell out their range (`1x … 3x`, `0 … 100`) with the value in the caption.
- **Speed is a range slider, 1×–3× in 0.05 steps**; **Volume is a 0–100 slider** whose caption doubles as the mute toggle. Both are remembered across sessions.
- Closing the rail also pauses playback and the choice survives a reload; the top bar's player button — or pressing play anywhere — brings it back.
- A saved position is only reused when it is at least 5 s in and more than 10 s from the end; anything else starts the chapter over. When a chapter ends, the next one starts after 700 ms.
- If the browser refuses a media URL (`NotSupportedError`), the player re-requests it once with a fresh marker instead of asking for a second click.
- Audio is ready before you ask for it: the backend builds the ten chapters ahead of wherever you are listening (plus two behind), one chapter at a time, so pressing play returns an already-finished file. Nothing outside that window is touched, `AUTO_AUDIO_PREFETCH_CHAPTERS=0` widens it to the whole story, and `AUTO_AUDIO=off` turns the head start off.

## Composer and import

- New story opens as a two-column sheet: the text on the left, *Voice* and *Generate at* on the right. It takes **pasted text** or an **`.txt` / `.epub` file**, generates at `1×`, `0.9×`, `1.15×` or `1.3×`, and shows a live plan of what will be read.
- Text is split into **episodes of about one hour of listening** (≈54 000 characters). Cuts land on a paragraph break, then a sentence end, then a word — never mid-word — and the episodes are titled `Episode 1`, `Episode 2`, …
- EPUB text is read through the OPF spine in reading order (nav document skipped, title taken from the TOC), then split into the same hour-long episodes. Uploads stop at 50 MB.
- The chapter editor adds a chapter, imports files, and lists existing chapters with multi-select delete. **Editing the text or changing the voice invalidates the cached audio** and queues generation again.
