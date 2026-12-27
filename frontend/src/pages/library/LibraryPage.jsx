import { useMemo, useRef, useState } from "react";
import { Link } from "../../app/router";
import { useStories } from "../../entities/story";
import { usePlayer } from "../../features/audio-player/model/usePlayer";
import { useActiveStory } from "../../features/audio-player/model/useActiveStory";
import { VOICES } from "../../features/audio-player/config";
import { ActionButton, ConfirmDialog, toast } from "../../shared/ui";
import { coverStyle } from "../../shared/lib/storyCover";
import { slugOf } from "../../shared/lib/slug";
import { StoryMenu } from "./StoryMenu";
import "./library.css";

const chaptersOf = (story) => story.chapters.length;
const readyOf = (story) => story.chapters.filter((chapter) => chapter.audioUrl).length;

export function LibraryPage() {
  const { items: stories, status, refresh, remove } = useStories();
  const { settings, play } = usePlayer();
  const active = useActiveStory();

  const [query, setQuery] = useState("");
  const [menu, setMenu] = useState(null);
  const [pendingDelete, setPendingDelete] = useState(null);
  const [deleting, setDeleting] = useState(false);
  const [leavingId, setLeavingId] = useState(null);
  const searchRef = useRef(null);

  const onSearchKeyDown = (event) => {
    if (event.key === "/" && document.activeElement !== searchRef.current) {
      event.preventDefault();
      searchRef.current?.focus();
    }
  };

  const shown = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return stories
      .filter((story) => !needle || `${story.title} ${slugOf(story)}`.toLowerCase().includes(needle))
      // The story being listened to stays on top; the rest keep the server's recency order
      .sort((left, right) => (left.id === active?.id ? 0 : 1) - (right.id === active?.id ? 0 : 1));
  }, [stories, query, active]);

  // Cover colours follow the shelf order, so sorting the grid never recolours it
  const shelf = useMemo(() => new Map(stories.map((story, index) => [story.id, index])), [stories]);
  const voice = VOICES.find((item) => item.value === settings.voice)?.label ?? "Hoai My";

  const openMenu = (event, story) => {
    const rect = event.currentTarget.getBoundingClientRect();
    setMenu({
      story,
      anchor: { top: rect.top, bottom: rect.bottom, right: rect.right, trigger: event.currentTarget },
    });
  };

  const playStory = (story) => {
    setMenu(null);
    const first = story.chapters.find((chapter) => chapter.audioUrl);
    if (!first) {
      toast.error("Nothing to play yet", "This story has no audio chapters.");
      return;
    }
    play(story.id, first);
  };

  const deleteStory = async () => {
    const { id, title } = pendingDelete;
    setDeleting(true);
    try {
      await remove(id);
      setLeavingId(id);
      await new Promise((resolve) => setTimeout(resolve, 150));
      await refresh();
      toast.success(`Deleted "${title}"`, "The story and its chapters are gone.");
    } catch (error) {
      toast.error("Could not delete the story", error.message);
    } finally {
      setDeleting(false);
      setPendingDelete(null);
      setLeavingId(null);
    }
  };

  return (
    <div className="library" onKeyDown={onSearchKeyDown}>
      <div className="content-head">
        <div className="grow">
          <h1>Story library</h1>
          <p className="lede">Pick a story, then choose a chapter to start listening.</p>
        </div>

        <div className="search">
          {/* The config's own magnifier, not the icon library's */}
          <svg className="ico" viewBox="0 0 24 24" aria-hidden="true">
            <circle cx="11" cy="11" r="6" />
            <path d="M16 16l4 4" />
          </svg>
          <input
            ref={searchRef}
            type="search"
            value={query}
            placeholder="Search stories…"
            aria-label="Search stories"
            onChange={(event) => setQuery(event.target.value)}
          />
        </div>
      </div>

      <div className="grid">
        {shown.map((story) => {
          // The config marks the story that sits in the rail, playing or not
          const listening = active?.id === story.id;
          const chapters = chaptersOf(story);
          return (
            <article
              key={story.id}
              className={`card${listening ? " is-active" : ""}${leavingId === story.id ? " is-leaving" : ""}`}
            >
              <div className="cover" style={coverStyle(shelf.get(story.id) ?? 0)}>
                <span className="cover-tag">
                  {chapters} {chapters === 1 ? "chapter" : "chapters"}
                </span>
                {listening && <span className="cover-state">Listening</span>}
              </div>

              <div>
                <h3 className="card-title">
                  <Link to={`/story/${story.id}`}>{story.title}</Link>
                </h3>
                <p className="card-meta">
                  {`${voice} · ${chapters} ${chapters === 1 ? "chapter" : "chapters"} · ${
                    readyOf(story) === 0 ? "No audio" : "Audio ready"
                  }`}
                </p>
              </div>

              <div className="card-foot">
                <span className="slug">{slugOf(story)}</span>
                <ActionButton
                  square
                  className="card-manage"
                  data-menu={story.id}
                  onClick={(event) => openMenu(event, story)}
                  aria-haspopup="menu"
                  aria-expanded={menu?.story.id === story.id}
                  aria-label={`More actions for ${story.title}`}
                >
                  {/* Three dots drawn as the config does: stroked r1.4 circles at 6 / 12 / 18 */}
                  <svg
                    width="18"
                    height="18"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.7"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                  >
                    <circle cx="6" cy="12" r="1.4" />
                    <circle cx="12" cy="12" r="1.4" />
                    <circle cx="18" cy="12" r="1.4" />
                  </svg>
                </ActionButton>
              </div>
            </article>
          );
        })}
      </div>

      <div className={`empty${status === "succeeded" && shown.length === 0 ? " is-on" : ""}`}>
        <h2>{query ? "No stories match" : "Nothing here yet"}</h2>
        <p>
          {stories.length === 0
            ? "Create your first story to start listening."
            : "Clear the search to see every story."}
        </p>
      </div>

      {status === "failed" && <p className="lib-note">Could not load the library. Reload the page.</p>}

      {menu && (
        <StoryMenu
          story={menu.story}
          anchor={menu.anchor}
          onClose={() => setMenu(null)}
          onPlay={playStory}
          onDelete={(story) => {
            setMenu(null);
            setPendingDelete(story);
          }}
        />
      )}

      {pendingDelete && (
        <ConfirmDialog
          eyebrow="Delete"
          title="Delete this story?"
          subject={{
            name: pendingDelete.title,
            slug: slugOf(pendingDelete),
            meta: `${chaptersOf(pendingDelete)} ${
              chaptersOf(pendingDelete) === 1 ? "chapter" : "chapters"
            } · ${readyOf(pendingDelete)} with audio`,
            style: coverStyle(shelf.get(pendingDelete.id) ?? 0),
          }}
          description="Every chapter and its rendered audio leaves the library with it."
          note="This cannot be undone"
          confirmLabel="Delete story"
          busy={deleting}
          onConfirm={deleteStory}
          onCancel={() => {
            if (!deleting) setPendingDelete(null);
          }}
        />
      )}
    </div>
  );
}
