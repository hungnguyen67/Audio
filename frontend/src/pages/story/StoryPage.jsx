import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useDispatch, useSelector } from "react-redux";
import { Download, Plus } from "lucide-react";
import { fetchStories, selectStories, selectStoryById } from "../../entities/story";
import { ChapterEditorModal, useChapterEditor } from "../../features/chapter-editor";
import { useChapterDownload } from "../../features/story-download";
import { usePlayer } from "../../features/audio-player/model/usePlayer";
import { slugOf } from "../../shared/lib/slug";
import { Pagination, toast } from "../../shared/ui";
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
  const story = useSelector(selectStoryById(storyId));
  const stories = useSelector(selectStories);
  const editor = useChapterEditor();
  const { current, loaded, play, audio, isPlaying, openRail } = usePlayer();
  const { busy, download } = useChapterDownload(storyId);
  const dispatch = useDispatch();

  const [picked, setPicked] = useState([]);
  const [liveSeconds, setLiveSeconds] = useState(0);

  const chapters = story?.chapters ?? [];
  // The chapter the bookmark points at, plus the slot it sits in: the list opens on that page
  // rather than on page 1, so a story picked up at episode 7 does not start by hiding it.
  const resume = resumeChapter(chapters, storyId, current);
  const resumeIndex = resume ? chapters.findIndex((chapter) => chapter.id === resume.id) : -1;
  const [page, setPage] = useState(() => pageOfIndex(resumeIndex));
  // One jump per story: browsing to another page afterwards must not be undone by a refresh.
  const jumped = useRef(resumeIndex >= 0 ? storyId : null);

  // The list is a snapshot of what the server last saved, so the chapter on the <audio> has to
  // follow the clock or its row freezes at the position it had when the page opened.
  useEffect(() => {
    const onTime = () => setLiveSeconds(Math.floor(audio.currentTime));
    audio.addEventListener("timeupdate", onTime);
    return () => audio.removeEventListener("timeupdate", onTime);
  }, [audio]);

  // A story opened by link or reload may still be fetching its chapters: the jump waits for them,
  // and switching to another story gets its own jump (a story with no bookmark starts on page 1).
  useEffect(() => {
    if (jumped.current === storyId || !chapters.length) return;
    jumped.current = storyId;
    setPage(pageOfIndex(resumeIndex));
  }, [chapters.length, resumeIndex, storyId]);

  // Pull the saved truth back in whenever the page opens or the playing chapter changes (auto
  // advance included), so a finished chapter flips to "Listened" instead of keeping an old number.
  useEffect(() => {
    dispatch(fetchStories());
  }, [dispatch, storyId, current?.chapterId]);

  const ready = useMemo(() => chapters.filter((chapter) => chapter.audioUrl), [chapters]);
  const chosen = ready.filter((chapter) => picked.includes(chapter.id));
  const target = chosen.length ? chosen : ready;
  const allPicked = ready.length > 0 && chosen.length === ready.length;

  // The server generates the audio for missing chapters in the background, one at a time. While
  // any chapter is still waiting for its audio, re-read the list on a slow beat so a finished
  // chapter appears by itself; once every chapter has audio (or failed) the polling stops.
  const waiting = chapters.some((chapter) => !chapter.audioUrl && chapter.audioState !== "error");
  useEffect(() => {
    if (!waiting) return;
    const timer = setInterval(() => dispatch(fetchStories()), AUDIO_POLL_MS);
    return () => clearInterval(timer);
  }, [dispatch, waiting]);

  // A chapter can vanish under the current page (delete, re-import), so clamp before slicing.
  const pageCount = Math.max(1, Math.ceil(chapters.length / PAGE_SIZE));
  const visiblePage = Math.min(page, pageCount);
  const visible = chapters.slice((visiblePage - 1) * PAGE_SIZE, visiblePage * PAGE_SIZE);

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

  const toggle = (id) =>
    setPicked((list) => (list.includes(id) ? list.filter((item) => item !== id) : [...list, id]));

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
          <button
            type="button"
            className="btn btn-ghost"
            onClick={() => download(target, (error) => toast.error("Download failed", error.message))}
            disabled={!target.length || busy}
            title="Merge these chapters into one MP3"
          >
            <Download size={18} strokeWidth={1.7} aria-hidden="true" />
            {busy ? "Merging…" : `Download (${target.length})`}
          </button>
          <button type="button" className="btn btn-primary" onClick={() => editor.actions.openStory(story)}>
            <Plus size={18} strokeWidth={1.7} aria-hidden="true" />
            Add chapter
          </button>
        </div>
      </header>

      <section className="shelf">
        <div className="shelf-head">
          <div className="shelf-title">
            <h2>Chapter list</h2>
            <span className="shelf-count">
              {chosen.length}/{ready.length} selected
            </span>
          </div>

          <label className="check">
            <input
              type="checkbox"
              checked={allPicked}
              disabled={!ready.length}
              onChange={() => setPicked(allPicked ? [] : ready.map((chapter) => chapter.id))}
            />
            Select all
          </label>
        </div>

        {chapters.length === 0 ? (
          <p className="shelf-empty">No chapters yet. Add the first one to start listening.</p>
        ) : (
          <>
            <div className="chapters-table">
              <div className="chapters-head">
                <span />
                <span>#</span>
                <span>Chapter</span>
                <span>Status</span>
                <span />
              </div>

              {visible.map((chapter) => {
                // "Live" means the <audio> really holds this chapter; a chapter the app only
                // remembered from the last session still starts through play() so it can resume.
                // A chapter without audio can never be the live one, whatever the player holds.
                const isLive = loaded && !!chapter.audioUrl && current?.chapterId === chapter.id;
                const isPicked = picked.includes(chapter.id);
                // The bookmark row: where this story was left off, marked even when nothing plays.
                const isResume = resume?.id === chapter.id;
                // How much of the chapter is behind you: the row's own rule tinted from the left
                // plus the number in the status cell, so a glance tells listened from unheard.
                const progress = progressOf(chapter, isLive ? liveSeconds : undefined);
                return (
                  <div
                    key={chapter.id}
                    className={`chapters-row${isLive ? " is-live" : ""}${isPicked ? " is-picked" : ""}${isResume ? " is-resume" : ""}`}
                  >
                    <input
                      type="checkbox"
                      className="row-check"
                      checked={isPicked}
                      disabled={!chapter.audioUrl}
                      onChange={() => toggle(chapter.id)}
                      aria-label={`Select ${chapter.title}`}
                    />

                    <span className="cell-no">{String(chapter.number).padStart(2, "0")}</span>

                    <span className="cell-title">{chapter.title}</span>

                    <span className={`cell-state${chapter.audioUrl ? " is-ready" : ""}`}>
                      <i aria-hidden="true" />
                      {stateLabel(chapter, progress)}
                    </span>

                    <span className="cell-actions">
                      <button
                        type="button"
                        className="act-play"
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
                        aria-label={`${isLive && isPlaying ? "Pause" : "Play"} ${chapter.title}`}
                      >
                        {isLive && isPlaying ? "Pause" : "Play"}
                      </button>
                    </span>

                    {progress > 0 && (
                      <span
                        className="row-progress"
                        style={{ width: `${progress}%` }}
                        aria-hidden="true"
                      />
                    )}
                  </div>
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
