import { createContext, useCallback, useContext, useMemo, useRef, useState } from "react";
import { storiesApi } from "./api";

/**
 * The library list lives here: one fetch, a few writes, and the status the skeleton reads. It is a
 * plain context instead of a store — the app has a single collection, and the reducers it used to
 * carry only ever replaced `items` or patched a title.
 */
const StoriesContext = createContext(null);

/** The fields a row can render differently by, so two reads compare on what the screen can show. */
const CHAPTER_FIELDS = [
  "id",
  "number",
  "title",
  "audioUrl",
  "durationSeconds",
  "positionSeconds",
  "listened",
  "audioState",
];

const sameChapter = (left, right) => CHAPTER_FIELDS.every((field) => left[field] === right[field]);

/**
 * The 8 s poll runs while a chapter is still being generated, and most answers are the same list.
 * Comparing them costs one walk; assigning a fresh array would re-render every memo below and every
 * card on the shelf for nothing.
 */
const sameLibrary = (before, after) =>
  before.length === after.length &&
  before.every((story, index) => {
    const next = after[index];
    return (
      story.id === next.id &&
      story.title === next.title &&
      story.description === next.description &&
      story.chapters.length === next.chapters.length &&
      story.chapters.every((chapter, at) => sameChapter(chapter, next.chapters[at]))
    );
  });

export function StoriesProvider({ children }) {
  const [items, setItems] = useState([]);
  const [status, setStatus] = useState("idle");
  // The skeleton belongs to the first read only; later polls are silent until something changes.
  const filled = useRef(false);
  const inFlight = useRef(false);

  /** Re-read the list. Concurrent calls collapse into the first one, like the old thunk's condition. */
  const refresh = useCallback(async () => {
    if (inFlight.current) return null;
    inFlight.current = true;
    if (!filled.current) setStatus("loading");
    try {
      const stories = await storiesApi.list();
      filled.current = true;
      setItems((current) => (sameLibrary(current, stories) ? current : stories));
      setStatus("succeeded");
      return stories;
    } catch (error) {
      setStatus("failed");
      throw error;
    } finally {
      inFlight.current = false;
    }
  }, []);

  const create = useCallback((title) => storiesApi.create(title), []);

  const rename = useCallback(async (id, title) => {
    const story = await storiesApi.update(id, title);
    setItems((list) => list.map((item) => (item.id === id ? { ...item, title: story.title } : item)));
    return story;
  }, []);

  const remove = useCallback((id) => storiesApi.remove(id), []);

  const value = useMemo(
    () => ({ items, status, refresh, create, rename, remove }),
    [items, status, refresh, create, rename, remove],
  );

  return <StoriesContext.Provider value={value}>{children}</StoriesContext.Provider>;
}

export function useStories() {
  const context = useContext(StoriesContext);
  if (!context) throw new Error("useStories must be used inside StoriesProvider");
  return context;
}

/** One story by id, or null while the list is still loading or the id is unknown. */
export function useStory(id) {
  const { items } = useStories();
  return items.find((story) => story.id === id) ?? null;
}
