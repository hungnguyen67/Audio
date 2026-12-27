import { createContext, useCallback, useContext, useMemo, useRef, useState } from "react";
import { storiesApi } from "./api";

/**
 * The library list lives here: one fetch, a few writes, and the status the skeleton reads. It is a
 * plain context instead of a store — the app has a single collection, and the reducers it used to
 * carry only ever replaced `items` or patched a title.
 */
const StoriesContext = createContext(null);

export function StoriesProvider({ children }) {
  const [items, setItems] = useState([]);
  const [status, setStatus] = useState("idle");
  const loading = useRef(false);

  /** Re-read the list. Concurrent calls collapse into the first one, like the old thunk's condition. */
  const refresh = useCallback(async () => {
    if (loading.current) return null;
    loading.current = true;
    setStatus("loading");
    try {
      const stories = await storiesApi.list();
      setItems(stories);
      setStatus("succeeded");
      return stories;
    } catch (error) {
      setStatus("failed");
      throw error;
    } finally {
      loading.current = false;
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
