import { useEffect, useState } from "react";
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
  const pageSize = 5;
  const activeStoryId = player.current?.storyId;

  const playingHere =
    player.current?.storyId === storyId ? player.chapter : null;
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
          "Đang tải truyện..."
        ) : storiesStatus === "failed" ? (
          "Không tải được truyện. Vui lòng tải lại trang."
        ) : (
          <>
            Không tìm thấy truyện. <Link to="/library">Quay lại thư viện</Link>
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
  const readyAudioCount = readyChapters.length;

  const downloadMergedAudio = async () => {
    if (!readyAudioCount || isDownloading) return;
    setIsDownloading(true);
    try {
      const response = await fetch(`/api/stories/${storyId}/audio-download`);
      const contentType = response.headers.get("content-type") || "";
      if (!response.ok || !contentType.toLowerCase().includes("audio/mpeg")) {
        const body = await response.text();
        let message = `Máy chủ chưa trả về file MP3 (HTTP ${response.status}).`;
        try {
          const error = JSON.parse(body);
          if (error.message) message = error.message;
        } catch {
          if (contentType.toLowerCase().includes("text/html")) {
            message = "Backend chưa được khởi động lại sau cập nhật. Hãy khởi động lại backend rồi thử lại.";
          }
        }
        throw new Error(message);
      }

      const audioFile = await response.blob();
      const url = URL.createObjectURL(audioFile);
      const link = document.createElement("a");
      const safeTitle = story.title.replace(/[\\/:*?"<>|]+/g, "_").trim() || "audio";
      link.href = url;
      link.download = `${safeTitle}-gop-2x.mp3`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (error) {
      toast.error("Không thể tải audio", error.message || "Vui lòng thử lại.", 6000);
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
            onClick={downloadMergedAudio}
            disabled={!readyAudioCount || isDownloading}
            title={
              !readyAudioCount
                ? "Chưa có tập audio nào tạo thành công"
                : "Gộp các tập đã hoàn tất thành một file MP3 tốc độ 2×"
            }
          >
            <Download size={12} aria-hidden="true" />
            {isDownloading
              ? "Đang ghép audio..."
              : `Tải audio (${readyAudioCount})`}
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
