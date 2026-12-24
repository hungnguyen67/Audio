import { useEffect, useLayoutEffect, useRef, useState } from "react";

const WIDTH = 188;
const GAP = 6;
const EDGE = 8;

const ICONS = {
  play: ["M8 5l11 7-11 7z"],
  download: ["M12 4v10", "M8 11l4 4 4-4", "M5 19h14"],
  cover: ["M4 5h16v14H4z", "M4 15l4-4 4 4 3-3 5 5"],
  delete: ["M5 7h14", "M9 7V5h6v2", "M7 7l1 13h8l1-13"],
};

function Ico({ paths }) {
  return (
    <svg
      className="ico"
      width="15"
      height="15"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {paths.map((d) => (
        <path key={d} d={d} />
      ))}
    </svg>
  );
}

/**
 * The card menu from the config: a 188px panel hung 6px under the trigger,
 * flipped above when it would fall off the bottom, closed by an outside press,
 * Escape, a resize or any scroll.
 */
export function StoryMenu({ story, anchor, onClose, onPlay, onDownload, onCover, onDelete }) {
  const ref = useRef(null);
  const [pos, setPos] = useState(() => ({ left: Math.max(EDGE, anchor.right - WIDTH), top: anchor.bottom + GAP }));

  useLayoutEffect(() => {
    const { offsetHeight } = ref.current;
    const below = anchor.bottom + GAP;
    const top = below + offsetHeight > window.innerHeight - EDGE ? anchor.top - offsetHeight - GAP : below;
    setPos({ left: Math.max(EDGE, anchor.right - WIDTH), top: Math.max(EDGE, top) });
    ref.current.querySelector(".menu-item").focus();
  }, [anchor]);

  useEffect(() => {
    const onPress = (event) => {
      if (ref.current?.contains(event.target) || event.target.closest?.("[data-menu]")) return;
      onClose();
    };
    const onKey = (event) => {
      if (event.key !== "Escape") return;
      event.stopPropagation();
      anchor.trigger?.focus?.();
      onClose();
    };
    window.addEventListener("pointerdown", onPress, true);
    window.addEventListener("keydown", onKey);
    window.addEventListener("resize", onClose);
    window.addEventListener("scroll", onClose, true);
    return () => {
      window.removeEventListener("pointerdown", onPress, true);
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("resize", onClose);
      window.removeEventListener("scroll", onClose, true);
    };
  }, [anchor, onClose]);

  return (
    <div
      ref={ref}
      className="menu"
      role="menu"
      aria-label={`Actions for ${story.title}`}
      style={{ top: pos.top, left: pos.left, width: WIDTH }}
    >
      <button type="button" className="menu-item" role="menuitem" onClick={() => onPlay(story)}>
        <Ico paths={ICONS.play} />
        Play from start
      </button>
      <button type="button" className="menu-item" role="menuitem" onClick={() => onDownload(story)}>
        <Ico paths={ICONS.download} />
        Download audio
      </button>
      <button type="button" className="menu-item" role="menuitem" onClick={() => onCover(story)}>
        <Ico paths={ICONS.cover} />
        Edit cover
      </button>
      <div className="menu-sep" role="separator" />
      <button
        type="button"
        className="menu-item menu-item--danger"
        role="menuitem"
        onClick={() => onDelete(story)}
      >
        <Ico paths={ICONS.delete} />
        Delete story
      </button>
    </div>
  );
}
