/**
 * "Where was I" has one answer for the whole app: the chapter the player would resume. Both the list
 * (which page and row to open on) and the rail (which chapter to arm) read it from here, so they can
 * never disagree.
 *
 * The server's saved position is the source, not a bookmark in the browser: a bookmark belongs to one
 * origin and one machine, so a restart on another port — or the same app on another device — would
 * reopen a chapter that was left hours earlier.
 */
const RESUME_FLOOR_SECONDS = 5;
const RESUME_TAIL_SECONDS = 10;

const touchedAt = (chapter) => {
  const time = Date.parse(chapter.progressUpdatedAt ?? "");
  return Number.isFinite(time) ? time : 0;
};

/** The same chapter wins only when it was touched later; ties fall to the later episode. */
function touchedLater(chapter, other) {
  const [at, than] = [touchedAt(chapter), touchedAt(other)];
  return at === than ? (chapter.number ?? 0) > (other.number ?? 0) : at > than;
}

/**
 * The chapter to pick up: started, not finished, and far enough from both ends to be worth resuming —
 * the exact rule the player applies before it seeks, so the list never marks a chapter it would replay
 * from the first word. Among several, the one touched last wins.
 */
export function resumeChapterOf(chapters) {
  let best = null;
  for (const chapter of chapters ?? []) {
    const position = chapter.positionSeconds ?? 0;
    const total = chapter.durationSeconds ?? 0;
    if (chapter.listened || position < RESUME_FLOOR_SECONDS) continue;
    if (total > 0 && total - position < RESUME_TAIL_SECONDS) continue;
    if (!best || touchedLater(chapter, best)) best = chapter;
  }
  return best;
}

/** The chapter last listened to anywhere in the library, or null when nothing was ever started. */
export function lastListened(stories) {
  let best = null;
  for (const story of stories ?? []) {
    const chapter = resumeChapterOf(story.chapters);
    if (chapter && (!best || touchedLater(chapter, best.chapter))) {
      best = { storyId: story.id, chapterId: chapter.id, chapter };
    }
  }
  return best ? { storyId: best.storyId, chapterId: best.chapterId } : null;
}
