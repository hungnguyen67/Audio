import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useSelector } from "react-redux";
import { Download } from "lucide-react";
import {
  selectStoriesStatus,
  selectStoryById,
} from "../../entities/story";
import { storiesApi } from "../../entities/story/api";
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
  const pageSize = 5;
  const activeStoryId = player.current?.storyId;

  const playingHere = player.current?.storyId === storyId ? player.chapter : null;
  const lastListened = playingHere?.number ?? savedChapterNumber;

  useEffect(() => {
    setPage(1);
  }, [storyId]);

  useEffect(() => {
    if (activeStoryId && activeStoryId !== storyId) stop();
  }, [activeStoryId, stop, storyId]);

  // Nhảy tới trang chứa chương đang nghe / đã nghe gần nhất.
  useEffect(() => {
    if (!story || !lastListened) return;
    const index = story.chapters.findIndex((chapter) => chapter.number === lastListened);
    if (index >= 0) setPage(Math.floor(index / pageSize) + 1);
  }, [storyId, story?.chapters.length, lastListened, pageSize]);

  if (!story) {
    return (
      <div className="story-not-found" role="status">
        {storiesStatus === "idle" || storiesStatus === "loading" ? (
          "Đang tải truyện..."
        ) : (
          <>
            Không tìm thấy truyện.{" "}
            <Link to="/library">
              Quay lại thư viện
            </Link>
          </>
        )}
      </div>
    );
  }

  const visibleChapters = story.chapters.slice((page - 1) * pageSize, page * pageSize);
  const readyAudioCount = story.chapters.reduce(
    (count, chapter) => count + (Number(chapter.audioCount) || 0),
    0,
  );

  const downloadAudios = async () => {
    if (isDownloading || !readyAudioCount) return;
    setIsDownloading(true);
    try {
      const archive = await storiesApi.downloadAudios(storyId);
      const url = URL.createObjectURL(archive);
      const link = document.createElement("a");
      const safeTitle = story.title.replace(/[\\/:*?"<>|]+/g, "_").trim() || "audio";
      link.href = url;
      link.download = `${safeTitle}-audio.zip`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      toast.success("Đã tải audio", `Đã tải ${readyAudioCount} tập đã tạo thành công.`, 4000);
    } catch (error) {
      toast.error("Không thể tải audio", error.message || "Vui lòng thử lại.", 5000);
    } finally {
      setIsDownloading(false);
    }
  };

  return (
    <section className="story-page">
      <PageHero
        className="story-page-hero"
        title="Chạm để lắng nghe"
        description={
          lastListened ? `Đã nghe đến tập ${lastListened}` : "Chưa nghe tập nào"
        }
        actions={
          <button
            type="button"
            className="btn btn-outline story-download-button"
            onClick={downloadAudios}
            disabled={isDownloading || !readyAudioCount}
            title={!readyAudioCount ? "Chưa có tập audio nào tạo thành công" : undefined}
          >
            <Download size={12} aria-hidden="true" />
            {isDownloading ? "Đang tải..." : `Tải audio (${readyAudioCount})`}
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
        />
        <div className="story-player-col">
          <PlayerCard />
        </div>
      </div>
    </section>
  );
}
