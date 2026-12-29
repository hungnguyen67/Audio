import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useParams } from "../../app/router";
import { Headphones, Plus } from "../../shared/ui/icons";
import { useStories, useStory, storiesApi } from "../../entities/story";
import { ChapterEditorModal, useChapterEditor } from "../../features/chapter-editor";
import { usePlayer } from "../../features/audio-player/model/usePlayer";
import { slugOf } from "../../shared/lib/slug";
import { Pagination } from "../../shared/ui";
import "./story.css";

const PAGE_SIZE = 6;
/** A chapter counts as listened once this much of it is behind you. */
const LISTENED_PERCENT = 98;
/** The server generates the audio for a chapter on its own; the list follows it on this beat. */
const AUDIO_POLL_MS = 8000;

/**
 * How much of a chapter is behind you. `listened` is the server's latch: it stays true once the end
 * was reached, even if replaying the chapter rewound the position afterwards.
 */
function progressOf(chapter, playedSeconds) {
  if (chapter.listened) return 100;
  const total = chapter.durationSeconds || 0;
  const played = playedSeconds ?? chapter.positionSeconds ?? 0;
  if (total <= 0 || played <= 0) return 0;
  return Math.min(100, Math.round((played / total) * 100));
}

function stateLabel(chapter, progress) {
  if (chapter.audioUrl) {
    if (progress >= LISTENED_PERCENT) return "Listened";
    if (progress > 0) return `${progress}% listened`;
    return "Audio ready";
  }
  if (chapter.audioState === "generating") return "Generating audio";
  if (chapter.audioState === "error") return "Audio failed";
  return "No audio yet";
}

/** A chapter that was started and not finished: the one "where was I" has to name. */
function isHalfway(chapter) {
  if (chapter.listened) return false;
  const progress = progressOf(chapter);
  return progress > 0 && progress < LISTENED_PERCENT;
}

/** The right-hand caption of the resume block: percent behind you, minutes ahead. */
function resumeMeta(chapter, progress, live) {
  const total = chapter.durationSeconds || 0;
  const left = total > 0 ? Math.max(1, Math.round((total * (100 - progress)) / 100 / 60)) : 0;
  if (!chapter.audioUrl) {
    return chapter.audioState === "generating" ? "Generating audio" : "No audio yet";
  }
  if (progress > 0) return left ? `${progress}% · ${left} min left` : `${progress}%`;
  if (live) return left ? `${left} min left` : "Playing";
  return total ? `${Math.round(total / 60)} min` : "Not started";
}

/**
 * The chapter the listener left off on, when it still exists. A deleted chapter hands the mark to
 * its successor (the episode that slid up into its place), and failing that to its predecessor —
 * so the bookmark always lands on a real row instead of on a hole in the list.
 */
function resumeChapter(chapters, storyId, last) {
  if (!chapters.length || last?.storyId !== storyId) return null;
  const exact = chapters.find((chapter) => chapter.id === last.chapterId);
  if (exact) return exact;
  if (!Number.isInteger(last.number)) return null;
  const after = chapters.find((chapter) => chapter.number > last.number);
  if (after) return after;
  return chapters.findLast((chapter) => chapter.number < last.number) ?? null;
}

const pageOfIndex = (index) => (index < 0 ? 1 : Math.floor(index / PAGE_SIZE) + 1);

export function StoryPage() {
  const { storyId } = useParams();
  const story = useStory(storyId);
  const { items: stories, refresh } = useStories();
  const editor = useChapterEditor();
  const { current, loaded, play, audio, isPlaying, openRail } = usePlayer();

  const [liveSeconds, setLiveSeconds] = useState(0);

  const chapters = story?.chapters ?? [];
  // The chapter the bookmark points at, plus the slot it sits in: the list opens on that page
  // rather than on page 1, so a story picked up at episode 7 does not start by hiding it.
  const resume = resumeChapter(chapters, storyId, current);
  const resumeIndex = resume ? chapters.findIndex((chapter) => chapter.id === resume.id) : -1;
  const [page, setPage] = useState(() => pageOfIndex(resumeIndex));
  // One jump per story: browsing to another page afterwards must not be undone by a refresh.
  const jumped = useRef(resumeIndex >= 0 ? storyId : null);

  // A story opened by link or reload may still be fetching its chapters: the jump waits for them,
  // and switching to another story gets its own jump (a story with no bookmark starts on page 1).
  useEffect(() => {
    if (jumped.current === storyId || !chapters.length) return;
    jumped.current = storyId;
    setPage(pageOfIndex(resumeIndex));
  }, [chapters.length, resumeIndex, storyId]);

  // Opening the story is the earliest sign of what is about to be played, so it starts the server
  // building this story's audio ahead of the click — one chapter at a time, and nothing else in the
  // library. Sent once per story; the resume chapter is only a hint about where to start.
  const prefetched = useRef(null);
  const resumeId = resume?.id ?? null;
  useEffect(() => {
    if (prefetched.current === storyId || !chapters.length) return;
    prefetched.current = storyId;
    storiesApi.prefetch(storyId, resumeId).catch(() => {});
  }, [chapters.length, resumeId, storyId]);

  // The chapter on air is the deepest layer, so the pager must name the page it sits on: play
  // episode 7 from the rail and the list turns to "Page 2 of 3" instead of leaving that row behind
  // on another page. One follow per chapter — flipping pages by hand afterwards is left alone.
  const followed = useRef(null);
  useEffect(() => {
    if (!current || current.storyId !== storyId || !chapters.length) return;
    if (followed.current === current.chapterId) return;
    followed.current = current.chapterId;
    const index = chapters.findIndex((chapter) => chapter.id === current.chapterId);
    if (index >= 0) setPage(pageOfIndex(index));
  }, [chapters, current, storyId]);

  // Pull the saved truth back in whenever the page opens or the playing chapter changes (auto
  // advance included), so a finished chapter flips to "Listened" instead of keeping an old number.
  useEffect(() => {
    refresh();
  }, [refresh, storyId, current?.chapterId]);

  const ready = useMemo(() => chapters.filter((chapter) => chapter.audioUrl), [chapters]);

  // The server generates the audio for missing chapters in the background, one at a time. While
  // any chapter is still waiting for its audio, re-read the list on a slow beat so a finished
  // chapter appears by itself; once every chapter has audio (or failed) the polling stops.
  const waiting = chapters.some((chapter) => !chapter.audioUrl && chapter.audioState !== "error");
  useEffect(() => {
    if (!waiting) return;
    // A hidden tab has nobody to show the new rows to, so it stops asking until it is looked at.
    const beat = () => {
      if (!document.hidden) refresh();
    };
    const timer = setInterval(beat, AUDIO_POLL_MS);
    return () => clearInterval(timer);
  }, [refresh, waiting]);

  // A chapter can vanish under the current page (delete, re-import), so clamp before slicing.
  const pageCount = Math.max(1, Math.ceil(chapters.length / PAGE_SIZE));
  const visiblePage = Math.min(page, pageCount);
  const visible = chapters.slice((visiblePage - 1) * PAGE_SIZE, visiblePage * PAGE_SIZE);

  // The list is a snapshot of what the server last saved, so the chapter on the <audio> has to
  // follow the clock — but only while that chapter is one of the rows on screen (or the one the
  // resume block names): otherwise every second of playback would re-render a page whose numbers
  // do not move.
  const liveOnPage =
    loaded &&
    !!current &&
    (visible.some((chapter) => chapter.id === current.chapterId) || current.chapterId === resume?.id);
  useEffect(() => {
    if (!liveOnPage) return;
    const onTime = () => setLiveSeconds(Math.floor(audio.currentTime));
    audio.addEventListener("timeupdate", onTime);
    onTime();
    return () => audio.removeEventListener("timeupdate", onTime);
  }, [audio, liveOnPage]);

  if (!story) {
    const loading = !stories.length;
    return (
      <div className="story">
        <div className="content-head">
          <div>
            <h1>{loading ? "Loading the story…" : "Story not found"}</h1>
            <p className="lede">
              {loading ? "Reading the library." : "This story no longer exists."}
            </p>
          </div>
        </div>
        {!loading && (
          <Link to="/library" className="btn btn-outline">
            Back to the library
          </Link>
        )}
      </div>
    );
  }

  const liveChapterId = loaded ? current?.chapterId ?? null : null;
  // Where the listener left off. The bookmark wins; a story opened in a fresh browser falls back to
  // whichever chapter the server says is half heard, and failing that to the first unheard one — so
  // the block always names the chapter the next press is meant to resume or start.
  const halfway = resume ?? chapters.find(isHalfway) ?? null;
  const halfwayProgress = halfway
    ? progressOf(halfway, liveChapterId === halfway.id ? liveSeconds : undefined)
    : 0;
  const halfwayDone = !!halfway && (halfway.listened || halfwayProgress >= LISTENED_PERCENT);
  const pending = halfway
    ? chapters.find((chapter) => chapter.number > halfway.number && !chapter.listened) ?? null
    : null;
  const spot = (!halfwayDone && halfway) || pending || chapters.find((chapter) => !chapter.listened) || null;
  const spotLive = !!spot && liveChapterId === spot.id;
  const spotProgress = spot ? progressOf(spot, spotLive ? liveSeconds : undefined) : 0;
  const midChapter = !!spot && spotProgress > 0 && spotProgress < LISTENED_PERCENT;

  return (
    <div className="story">
      <header className="story-head">
        <div className="story-head-text">
          <p className="crumb-slug">{slugOf(story)}</p>
          <h1>{story.title}</h1>
          <p className="story-meta">
            <span className="meta-pill">
              {chapters.length} {chapters.length === 1 ? "chapter" : "chapters"}
            </span>
            <span className="meta-pill">{ready.length} with audio</span>
          </p>
        </div>

        <div className="head-actions">
          {/* Speed lives in the rail alone, next to Volume */}
          <button type="button" className="btn btn-primary" onClick={() => editor.actions.openStory(story)}>
            <Plus strokeWidth={1.7} aria-hidden="true" />
            Add chapter
          </button>
        </div>
      </header>

      {/* Where was I: one block above the list, answering the question the shelf cannot — which
          episode is half heard. The whole block is the transport, like a row. */}
      {spot && (
        <button
          type="button"
          className={`now${spotLive ? " is-live" : ""}`}
          aria-label={`${spotLive && isPlaying ? "Pause" : "Play"} ${spot.title}`}
          onClick={() => {
            if (!spotLive) {
              play(story.id, spot);
              return;
            }
            // Live already: toggle in place, so the seconds since the last save are kept.
            if (isPlaying) audio.pause();
            else {
              openRail();
              audio.play().catch(() => {});
            }
          }}
        >
          <span className="now-kicker">
            <Headphones width={12} height={12} aria-hidden="true" />
            {midChapter ? "Currently listening" : "Up next"}
          </span>
          <span className="now-body">
            <span className="now-no">{String(spot.number).padStart(2, "0")}</span>
            <span className="now-title">{spot.title}</span>
            <span className="now-meta">{resumeMeta(spot, spotProgress, spotLive)}</span>
            <span className="now-go">
              {spotLive && isPlaying ? "Pause" : midChapter ? "Continue" : "Start"}
            </span>
          </span>
          <span className="now-bar" aria-hidden="true">
            <i style={{ width: `${spotProgress}%` }} />
          </span>
        </button>
      )}

      <section className="shelf">
        <div className="shelf-head">
          <div className="shelf-title">
            <h2>Chapter list</h2>
          </div>
        </div>

        {chapters.length === 0 ? (
          <p className="shelf-empty">No chapters yet. Add the first one to start listening.</p>
        ) : (
          <>
            <div className="chapters-table">
              <div className="chapters-head">
                <span>#</span>
                <span>Chapter</span>
                <span>Status</span>
              </div>

              {visible.map((chapter) => {
                // "Live" means the <audio> really holds this chapter; a chapter the app only
                // remembered from the last session still starts through play() so it can resume.
                // A chapter without audio can never be the live one, whatever the player holds.
                const isLive = loaded && !!chapter.audioUrl && current?.chapterId === chapter.id;
                // The bookmark row: the chapter the block above names, marked even when nothing plays.
                const isResume = spot?.id === chapter.id;
                // How much of the chapter is behind you: the row's own rule tinted from the left
                // plus the number in the status cell, so a glance tells listened from unheard.
                const progress = progressOf(chapter, isLive ? liveSeconds : undefined);
                return (
                  <button
                    key={chapter.id}
                    type="button"
                    className={`chapters-row${isLive ? " is-live" : ""}${isResume ? " is-resume" : ""}`}
                    /* The whole row is the transport: no separate dial to aim at */
                    aria-label={`${isLive && isPlaying ? "Pause" : "Play"} ${chapter.title}`}
                    onClick={() => {
                      if (!isLive) {
                        play(story.id, chapter);
                        return;
                      }
                      // The live chapter toggles in place: reloading it would jump back to the
                      // last saved position and swallow the seconds listened since.
                      if (isPlaying) audio.pause();
                      else {
                        openRail(); // sound must come with a visible player
                        audio.play().catch(() => {});
                      }
                    }}
                  >
                    <span className="cell-no">
                      {isLive ? (
                        /* The chapter that is on air trades its number for a level meter */
                        <span className="cell-live" aria-hidden="true">
                          <svg width="12" height="12" viewBox="0 0 12 12" fill="currentColor">
                            <rect x="0" y="3" width="2" height="6" rx="1" />
                            <rect x="5" y="0" width="2" height="12" rx="1" />
                            <rect x="10" y="4" width="2" height="4" rx="1" />
                          </svg>
                        </span>
                      ) : (
                        String(chapter.number).padStart(2, "0")
                      )}
                    </span>

                    <span className="cell-title">{chapter.title}</span>

                    <span className={`cell-state${chapter.audioUrl ? " is-ready" : ""}`}>
                      <i aria-hidden="true" />
                      {stateLabel(chapter, progress)}
                    </span>
                  </button>
                );
              })}
            </div>

            <Pagination
              total={chapters.length}
              page={visiblePage}
              pageSize={PAGE_SIZE}
              onPageChange={setPage}
              summaryOnLeft
            />
          </>
        )}
      </section>

      <ChapterEditorModal editor={editor} />
    </div>
  );
}
