import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { placeBox } from "./popover";
import "./popover.css";

/** The panel's two icons are drawn here once, at the size the config uses (15px, 1.7 stroke). */
function Glyph({ paths }) {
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

/** One row of a menu: icon, label, and the danger tint for the destructive entry. */
export function MenuItem({ icon, danger = false, onSelect, children }) {
  return (
    <button
      type="button"
      role="menuitem"
      className={`menu-item${danger ? " menu-item--danger" : ""}`}
      onClick={onSelect}
    >
      {icon ? <Glyph paths={icon} /> : null}
      {children}
    </button>
  );
}

export function MenuSeparator() {
  return <div className="menu-sep" role="separator" />;
}

/**
 * A menu hung on an element: portalled, flipped when it would fall off the bottom, closed by an
 * outside press, Escape, a resize or any scroll, and the trigger takes focus back on close. The
 * open/close rules live here so every menu in the app behaves the same way.
 */
export function PopoverMenu({ anchor, label, width = 188, onClose, children }) {
  const panel = useRef(null);
  const [pos, setPos] = useState(null);

  useLayoutEffect(() => {
    const element = panel.current;
    setPos(placeBox(anchor, { width, height: element.offsetHeight, align: "end" }));
    element.querySelector('[role="menuitem"]')?.focus();
  }, [anchor, width]);

  useEffect(() => {
    const onPress = (event) => {
      if (panel.current?.contains(event.target) || event.target.closest?.("[data-menu]")) return;
      onClose();
    };
    const onKey = (event) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        anchor.trigger?.focus?.();
        onClose();
        return;
      }
      // Arrow keys walk the items so the menu can be used without a pointer.
      if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
      const items = [...(panel.current?.querySelectorAll('[role="menuitem"]') ?? [])];
      if (!items.length) return;
      event.preventDefault();
      const step = event.key === "ArrowDown" ? 1 : -1;
      const index = items.indexOf(document.activeElement);
      items[(index + step + items.length) % items.length].focus();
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

  return createPortal(
    <div
      ref={panel}
      className="menu"
      role="menu"
      aria-label={label}
      style={{ width, top: pos?.top ?? 0, left: pos?.left ?? 0, visibility: pos ? "visible" : "hidden" }}
    >
      {children}
    </div>,
    document.body,
  );
}
