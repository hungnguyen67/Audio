import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useSelector } from "react-redux";
import {
  selectStoriesStatus,
  selectStoryById,
} from "../../entities/story";
import { PlayerCard, usePlayer } from "../../features/audio-player";
import { StoryChapterList } from "../../widgets/story-chapter-list";
import { PageHero } from "../../shared/ui";
import { useStoryProgress } from "../../features/story-progress";
import "./story.css";
import "../../shared/ui/PageLayout/page-layout.css";

export function StoryPage() {
  const { storyId } = useParams();
  const story = useSelector(selectStoryById(storyId));
  const storiesStatus = useSelector(selectStoriesStatus);
  const player = usePlayer();
  const { stop } = player;
  const savedChapterNumber = useStoryProgress(storyId);
  const [page, setPage] = useState(1);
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

  return (
    <section className="story-page">
      <PageHero
        className="story-page-hero"
        title="Chạm để lắng nghe"
        description={
          lastListened ? `Đã nghe đến tập ${lastListened}` : "Chưa nghe tập nào"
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
