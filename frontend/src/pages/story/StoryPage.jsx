import { useMemo, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useSelector } from "react-redux";
import { Download, Plus, Trash2 } from "lucide-react";
import { deleteStory, fetchStories, selectStories, selectStoryById } from "../../entities/story";
import { useDispatch } from "react-redux";
import { ChapterEditorModal, useChapterEditor } from "../../features/chapter-editor";
import { ChapterTextDialog } from "../../features/chapter-text/ChapterTextDialog";
import { useChapterDownload } from "../../features/story-download";
import { usePlayer } from "../../features/audio-player/model/usePlayer";
import { slugOf } from "../../shared/lib/slug";
import { coverStyle } from "../../shared/lib/storyCover";
import { useStoryPhotos } from "../../shared/lib/storyPhoto";
import { ConfirmDialog, toast } from "../../shared/ui";
import "./story.css";

export function StoryPage() {
  const { storyId } = useParams();
  const story = useSelector(selectStoryById(storyId));
  const stories = useSelector(selectStories);
  const dispatch = useDispatch();
  const editor = useChapterEditor();
  const { current, play, audio, isPlaying } = usePlayer();
  const { busy, download } = useChapterDownload(storyId);
  const photos = useStoryPhotos();

  const [picked, setPicked] = useState([]);
  const [confirming, setConfirming] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [reading, setReading] = useState(null);

  const chapters = story?.chapters ?? [];
  const ready = useMemo(() => chapters.filter((chapter) => chapter.audioCount), [chapters]);
  const chosen = ready.filter((chapter) => picked.includes(chapter.id));
  const target = chosen.length ? chosen : ready;
  const allPicked = ready.length > 0 && chosen.length === ready.length;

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

  const removeStory = async () => {
    setDeleting(true);
    try {
      await dispatch(deleteStory(story.id)).unwrap();
      await dispatch(fetchStories()).unwrap();
      toast.success(`Deleted "${story.title}"`, `${chapters.length} chapters were removed.`);
    } catch (error) {
      toast.error("Could not delete the story", error.message);
    } finally {
      setDeleting(false);
      setConfirming(false);
    }
  };

  return (
    <div className="story">
      <div className="content-head">
        <div className="grow">
          <p className="crumb-slug">{slugOf(story)}</p>
          <h1>{story.title}</h1>
          <p className="lede">
            {`${chapters.length} ${chapters.length === 1 ? "chapter" : "chapters"} · ${ready.length} with audio`}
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
      </div>

      <section className="chapter-panel">
        <div className="chapter-head">
          <div>
            <h2>Chapter list</h2>
            <p>
              {chosen.length}/{ready.length} selected
            </p>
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
          <p className="chapter-empty">No chapters yet. Add the first one to start listening.</p>
        ) : (
          <ul className="chapter-rows">
            {chapters.map((chapter) => {
              const isLive = current?.chapterId === chapter.id;
              return (
                <li key={chapter.id} className={`chapter-row${isLive ? " is-live" : ""}`}>
                  <input
                    type="checkbox"
                    className="row-check"
                    checked={picked.includes(chapter.id)}
                    disabled={!chapter.audioCount}
                    onChange={() => toggle(chapter.id)}
                    aria-label={`Select ${chapter.title}`}
                  />
                  <span className="chapter-no">{String(chapter.number).padStart(2, "0")}</span>
                  <span className="chapter-text">
                    <span className="chapter-title">{chapter.title}</span>
                    <span className="chapter-meta">
                      {chapter.audioCount ? "Audio ready" : "No audio yet"}
                    </span>
                  </span>
                  <button
                    type="button"
                    className="chapter-peek"
                    onClick={() => setReading(chapter)}
                    aria-label={`Read the text of ${chapter.title}`}
                  >
                    Text
                  </button>
                  <button
                    onClick={() => {
                      if (!isLive) {
                        play(story.id, chapter);
                        return;
                      }
                      // The live chapter toggles in place: reloading it would jump back to the
                      // last saved position and swallow the seconds listened since.
                      if (isPlaying) audio.pause();
                      else audio.play().catch(() => {});
                    }}
                    aria-label={`${isLive && isPlaying ? "Pause" : "Play"} ${chapter.title}`}
                  >
                    {isLive && isPlaying ? "Pause" : "Play"}
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <button
        type="button"
        className="story-delete"
        onClick={() => setConfirming(true)}
      >
        <Trash2 size={14} strokeWidth={1.8} aria-hidden="true" />
        Delete this story
      </button>

      <ChapterEditorModal editor={editor} />

      {reading && <ChapterTextDialog chapter={reading} onClose={() => setReading(null)} />}

      {confirming && (
        <ConfirmDialog
          eyebrow="Delete"
          title="Delete this story?"
          subject={{
            name: story.title,
            slug: slugOf(story),
            meta: `${chapters.length} ${chapters.length === 1 ? "chapter" : "chapters"} · ${ready.length} with audio`,
            style: coverStyle(stories.findIndex((item) => item.id === story.id)),
            photo: photos[story.id],
          }}
          description="Every chapter and its rendered audio leaves the library with it."
          note="This cannot be undone"
          confirmLabel="Delete story"
          busy={deleting}
          onConfirm={removeStory}
          onCancel={() => {
            if (!deleting) setConfirming(false);
          }}
        />
      )}
    </div>
  );
}
