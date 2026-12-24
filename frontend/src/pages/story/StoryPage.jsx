import { useEffect, useRef, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useSelector } from "react-redux";
import { Download } from "lucide-react";
import { selectStoriesStatus, selectStoryById } from "../../entities/story";
import { PlayerCard, usePlayer } from "../../features/audio-player";
import { StoryChapterList } from "../../widgets/story-chapter-list";
import { PageHero, toast } from "../../shared/ui";
import { useStoryProgress } from "../../features/story-progress";
import "../../shared/ui/Button/button.css";
import "./story.css";

export function StoryPage() {
  const { storyId } = useParams();
  const story = useSelector(selectStoryById(storyId));
  const storiesStatus = useSelector(selectStoriesStatus);
  const player = usePlayer();
  const { stop } = player;
  const savedChapterNumber = useStoryProgress(storyId);
  const [page, setPage] = useState(1);
  const [isDownloading, setIsDownloading] = useState(false);
  const downloadAbort = useRef(null);
  const [selectedChapterIds, setSelectedChapterIds] = useState(() => new Set());
  const pageSize = 5;
  const activeStoryId = player.current?.storyId;

  const playingHere =
    player.current?.storyId === storyId ? player.chapter : null;
  const lastListened = playingHere?.number ?? savedChapterNumber;

  // A download belongs to one story only. Leaving the page, switching story or
  // the story disappearing (library reset) discards the pending merge instead of
  // leaving a stuck "Merging audio..." state behind.
  useEffect(() => {
    downloadAbort.current?.abort();
    return () => downloadAbort.current?.abort();
  }, [storyId]);

  useEffect(() => {
    if (!story) downloadAbort.current?.abort();
  }, [story]);

  useEffect(() => {
    setPage(1);
    setSelectedChapterIds(new Set());
  }, [storyId]);

  useEffect(() => {
    if (activeStoryId && activeStoryId !== storyId) stop();
  }, [activeStoryId, stop, storyId]);

  // Jumps to the page holding the chapter being heard or heard most recently.
  useEffect(() => {
    if (!story || !lastListened) return;
    const index = story.chapters.findIndex(
      (chapter) => chapter.number === lastListened,
    );
    if (index >= 0) setPage(Math.floor(index / pageSize) + 1);
  }, [storyId, story?.chapters.length, lastListened, pageSize]);

  if (!story) {
    const isLoading = storiesStatus === "idle" || storiesStatus === "loading";
    return (
      <div
        className="story-status-screen"
        role={isLoading ? "status" : storiesStatus === "failed" ? "alert" : "status"}
        aria-live="polite"
      >
        {isLoading ? (
          "Loading the story..."
        ) : storiesStatus === "failed" ? (
          "Could not load the story. Please reload the page."
        ) : (
          <>
            Story not found. <Link to="/library">Back to the library</Link>
          </>
        )}
      </div>
    );
  }

  const visibleChapters = story.chapters.slice(
    (page - 1) * pageSize,
    page * pageSize,
  );
  const readyChapters = story.chapters.filter((chapter) => chapter.audioUrl);
  const selectedReadyChapters = readyChapters.filter((chapter) =>
    selectedChapterIds.has(chapter.id),
  );
  const selectedAudioCount = selectedReadyChapters.length;

  const downloadMergedAudio = async () => {
    if (!selectedAudioCount || isDownloading) return;
    const controller = new AbortController();
    downloadAbort.current = controller;
    setIsDownloading(true);
    try {
      const response = await fetch(`/api/stories/${storyId}/audio-download`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          chapter_ids: selectedReadyChapters.map((chapter) => chapter.id),
        }),
        signal: controller.signal,
      });
      const contentType = response.headers.get("content-type") || "";
      if (!response.ok || !contentType.toLowerCase().includes("audio/mpeg")) {
        const body = await response.text();
        let message = `The server did not return an MP3 file (HTTP ${response.status}).`;
        try {
          const error = JSON.parse(body);
          if (error.message) message = error.message;
        } catch {
          if (contentType.toLowerCase().includes("text/html")) {
            message = "The backend was not restarted after the update. Restart it and try again.";
          }
        }
        throw new Error(message);
      }

      const audioFile = await response.blob();
      if (controller.signal.aborted) return;
      const url = URL.createObjectURL(audioFile);
      const link = document.createElement("a");
      link.href = url;
      const chapterNumbers = selectedReadyChapters
        .map((chapter) => chapter.number)
        .sort((left, right) => left - right);
      const firstChapter = chapterNumbers[0];
      const lastChapter = chapterNumbers[chapterNumbers.length - 1];
      const chapterRange =
        firstChapter === lastChapter
          ? `${firstChapter}`
          : `${firstChapter}-${lastChapter}`;
      link.download = `Chapter ${chapterRange}.mp3`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (error) {
      // Aborted on purpose (page left / story gone): nothing to report.
      if (error.name !== "AbortError") {
        toast.error("Could not download the audio", error.message || "Please try again.", 6000);
      }
    } finally {
      if (downloadAbort.current === controller) downloadAbort.current = null;
      setIsDownloading(false);
    }
  };

  return (
    <section className="story-page">
      <PageHero
        className="story-page-hero"
        title={story.title}
        description={`${story.chapters.length} ${story.chapters.length === 1 ? "chapter" : "chapters"} · ${
          lastListened ? `listened up to chapter ${lastListened}` : "nothing listened yet"
        }`}
        actions={
          <button
            type="button"
            className="btn btn-outline story-download-button"
            onClick={downloadMergedAudio}
            disabled={!selectedAudioCount || isDownloading}
            title={
              !selectedAudioCount
                ? "Select at least one chapter that already has audio"
                : `Merge ${selectedAudioCount} selected chapters into one 2× MP3`
            }
          >
            <Download size={14} aria-hidden="true" />
            {isDownloading
              ? "Merging audio..."
              : `Download audio (${selectedAudioCount})`}
          </button>
        }
      />

      <div className="story-wrap">
        <StoryChapterList
          chapters={visibleChapters}
          totalChapters={story.chapters.length}
          selectedChapterId={playingHere?.id}
          lastListenedChapter={lastListened}
          page={page}
          pageSize={pageSize}
          onPageChange={setPage}
          onSelectChapter={(chapter) => player.play(storyId, chapter)}
          selectedChapterIds={selectedChapterIds}
          selectedReadyChapterCount={selectedAudioCount}
          readyChapterCount={readyChapters.length}
          onToggleChapterSelection={(chapterId, checked) => {
            setSelectedChapterIds((current) => {
              const next = new Set(current);
              if (checked) next.add(chapterId);
              else next.delete(chapterId);
              return next;
            });
          }}
          onSelectAllReady={() => {
            setSelectedChapterIds(new Set(readyChapters.map((chapter) => chapter.id)));
          }}
          onClearSelection={() => setSelectedChapterIds(new Set())}
        />
        <div className="story-player-col">
          <PlayerCard storyId={storyId} />
        </div>
      </div>
    </section>
  );
}
