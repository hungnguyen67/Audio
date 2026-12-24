import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import "./select.css";

/**
 * The OS paints a native <select> popup in its own colours, which breaks the dark
 * surface, so every dropdown in the app renders this listbox instead: the trigger
 * keeps the config's 34px field and two-chevron caret, the panel stays on surface.
 * The panel is portalled to the body and placed against the trigger's rect, so a
 * dialog with overflow hidden still lets it open.
 */
export function Select({ value, options, onChange, ariaLabel, className = "", disabled = false }) {
  const [open, setOpen] = useState(false);
  const [box, setBox] = useState(null);
  const [cursor, setCursor] = useState(-1);
  const wrap = useRef(null);
  const trigger = useRef(null);
  const menu = useRef(null);
  const id = useId();
  const current = options.find((option) => option.value === value);

  const close = (refocus = false) => {
    setOpen(false);
    setCursor(-1);
    if (refocus) trigger.current?.focus();
  };

  const openMenu = () => {
    if (disabled || !options.length) return;
    const rect = wrap.current?.getBoundingClientRect();
    const height = Math.min(options.length * 32 + 12, 264);
    // Flip above the trigger when the panel would hang off the bottom.
    const up = rect && window.innerHeight - rect.bottom < height + 6 && rect.top > height + 6;
    if (rect) {
      setBox({
        left: rect.left,
        width: rect.width,
        top: up ? rect.top - height - 6 : rect.bottom + 6,
        maxHeight: height,
      });
    }
    setCursor(Math.max(0, options.findIndex((option) => option.value === value)));
    setOpen(true);
  };

  const commit = (index) => {
    const option = options[index];
    if (!option) return;
    onChange(option.value);
    close(true);
  };

  useEffect(() => {
    const dismiss = (event) => {
      const target = event.target;
      if (wrap.current?.contains(target) || menu.current?.contains(target)) return;
      setOpen(false);
    };
    // Any viewport move hides the panel, but never when the panel itself scrolls.
    const settle = (event) => {
      const target = event.target;
      if (target instanceof Node && (wrap.current?.contains(target) || menu.current?.contains(target))) return;
      setOpen(false);
    };
    document.addEventListener("mousedown", dismiss);
    window.addEventListener("resize", settle);
    window.addEventListener("scroll", settle, true);
    return () => {
      document.removeEventListener("mousedown", dismiss);
      window.removeEventListener("resize", settle);
      window.removeEventListener("scroll", settle, true);
    };
  }, []);

  useEffect(() => {
    if (!disabled) return;
    setOpen(false);
    setCursor(-1);
  }, [disabled]);

  useEffect(() => {
    const item = menu.current?.children[cursor];
    if (!open || !item) return;
    // Scroll the panel alone: scrollIntoView() would also move the page and dismiss it.
    const box = menu.current.getBoundingClientRect();
    const rect = item.getBoundingClientRect();
    if (rect.top < box.top) menu.current.scrollTop -= box.top - rect.top;
    else if (rect.bottom > box.bottom) menu.current.scrollTop += rect.bottom - box.bottom;
  }, [open, cursor]);

  const onKeyDown = (event) => {
    if (disabled) return;
    const { key } = event;

    if (!open) {
      if (key === "ArrowDown" || key === "ArrowUp" || key === "Enter" || key === " ") {
        event.preventDefault();
        openMenu();
      }
      return;
    }
    if (key === "Escape") {
      event.preventDefault();
      close(true);
    } else if (key === "Tab") {
      close();
    } else if (key === "ArrowDown" || key === "ArrowUp") {
      event.preventDefault();
      const step = key === "ArrowDown" ? 1 : -1;
      setCursor((index) => (index + step + options.length) % options.length);
    } else if (key === "Home" || key === "End") {
      event.preventDefault();
      setCursor(key === "Home" ? 0 : options.length - 1);
    } else if (key === "Enter" || key === " ") {
      event.preventDefault();
      commit(cursor);
    }
  };

  return (
    <div ref={wrap} className={`select${className ? ` ${className}` : ""}`}>
      <button
        ref={trigger}
        type="button"
        className="select-trigger"
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-activedescendant={open && cursor >= 0 ? `${id}-${cursor}` : undefined}
        disabled={disabled}
        onClick={() => (open ? close() : openMenu())}
        onKeyDown={onKeyDown}
      >
        <span className="select-value">{current?.label ?? ""}</span>
      </button>

      {open &&
        createPortal(
          <div
            ref={menu}
            className="select-menu"
            role="listbox"
            aria-label={ariaLabel}
            style={{ left: box.left, top: box.top, minWidth: box.width, maxHeight: box.maxHeight }}
          >
            {options.map((option, index) => (
              <button
                key={option.value}
                id={`${id}-${index}`}
                type="button"
                role="option"
                tabIndex={-1}
                className="select-option"
                aria-selected={option.value === value}
                data-cursor={index === cursor ? "true" : undefined}
                onMouseEnter={() => setCursor(index)}
                onClick={() => commit(index)}
              >
                {option.label}
              </button>
            ))}
          </div>,
          document.body,
        )}
    </div>
  );
}
