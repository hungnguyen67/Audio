import { createContext, useCallback, useContext, useMemo, useRef, useState } from "react";
import { storiesApi } from "./api";

/**
 * The library list lives here: one fetch, a few writes, and the status the skeleton reads. It is a
 * plain context instead of a store — the app has a single collection, and the reducers it used to
 * carry only ever replaced `items` or patched a title.
 */
const StoriesContext = createContext(null);

/**
 * The fields a row can render differently by. Two reads of the library compare on exactly these, so
 * the 8 s poll that runs while a chapter is still generating costs no re-render when nothing moved:
 * a fresh array would invalidate every memo below and re-draw the whole shelf.
 */
const SCREEN_FIELDS = [
  "id",
  "title",
  "description",
  "chapters",
  "number",
  "audioUrl",
  "durationSeconds",
  "positionSeconds",
  "listened",
  "progressUpdatedAt",
  "audioState",
];

const screenOf = (stories) => JSON.stringify(stories, SCREEN_FIELDS);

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
      setItems((current) => (screenOf(current) === screenOf(stories) ? current : stories));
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
