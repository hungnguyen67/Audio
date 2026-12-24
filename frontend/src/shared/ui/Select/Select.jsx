import { useEffect, useId, useRef, useState } from "react";
import "./select.css";

function ChevronDownIcon({ className = "" }) {
  return (
    <svg
      className={`select-chevron ${className}`}
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <polyline points="6 9 12 15 18 9" />
    </svg>
  );
}

function CheckIcon() {
  return (
    <svg
      className="select-option-check"
      width="14"
      height="14"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.4"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <polyline points="20 6 9 17 4 12" />
    </svg>
  );
}

export function Select({
  id,
  value,
  options,
  onChange,
  className = "",
  ariaLabel,
  disabled = false,
  placeholder = "Chọn...",
}) {
  const [isOpen, setIsOpen] = useState(false);
  const [openUp, setOpenUp] = useState(false);
  const [alignEnd, setAlignEnd] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const selectRef = useRef(null);
  const buttonRef = useRef(null);
  const menuRef = useRef(null);
  const generatedId = useId();
  const buttonId = id || `select-${generatedId}`;
  const menuId = `${buttonId}-menu`;

  const selectedIndex = options.findIndex((option) => option.value === value);
  const selectedOption = selectedIndex >= 0 ? options[selectedIndex] : null;

  const closeMenu = (restoreFocus = false) => {
    setIsOpen(false);
    setActiveIndex(-1);
    if (restoreFocus) buttonRef.current?.focus();
  };

  const openMenu = () => {
    if (disabled || !options.length) return;
    const bounds = selectRef.current?.getBoundingClientRect();
    const estimatedHeight = Math.min(options.length * 34 + 12, 288);
    if (bounds) {
      // Flip above the trigger when there is not enough room underneath it.
      setOpenUp(
        window.innerHeight - bounds.bottom < estimatedHeight && bounds.top > estimatedHeight,
      );
      // Keep the panel inside the viewport when the trigger sits near the right edge.
      setAlignEnd(bounds.left + Math.min(bounds.width, 200) > window.innerWidth - 12);
    }
    setActiveIndex(selectedIndex >= 0 ? selectedIndex : 0);
    setIsOpen(true);
  };

  const toggleMenu = () => (isOpen ? closeMenu(false) : openMenu());

  const commit = (index) => {
    const option = options[index];
    if (!option) return;
    onChange(option.value);
    closeMenu(true);
  };

  useEffect(() => {
    const handlePointerDown = (event) => {
      if (!selectRef.current?.contains(event.target)) setIsOpen(false);
    };
    // A panel left hanging over a scrolled page reads as a glitch, so dismiss it
    // as soon as the viewport moves — but never when the panel itself scrolls.
    const handleViewportChange = (event) => {
      if (event.target instanceof Node && selectRef.current?.contains(event.target)) return;
      setIsOpen(false);
    };
    document.addEventListener("mousedown", handlePointerDown);
    window.addEventListener("resize", handleViewportChange);
    window.addEventListener("scroll", handleViewportChange, true);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      window.removeEventListener("resize", handleViewportChange);
      window.removeEventListener("scroll", handleViewportChange, true);
    };
  }, []);

  useEffect(() => {
    if (disabled) {
      setIsOpen(false);
      setActiveIndex(-1);
    }
  }, [disabled]);

  useEffect(() => {
    if (!isOpen || activeIndex < 0) return;
    const menu = menuRef.current;
    const item = menu?.children[activeIndex];
    if (!menu || !item) return;
    // Scroll the panel only — scrollIntoView() would also scroll the page,
    // which then dismisses the very menu we are positioning.
    const menuRect = menu.getBoundingClientRect();
    const itemRect = item.getBoundingClientRect();
    if (itemRect.top < menuRect.top) {
      menu.scrollTop -= menuRect.top - itemRect.top;
    } else if (itemRect.bottom > menuRect.bottom) {
      menu.scrollTop += itemRect.bottom - menuRect.bottom;
    }
  }, [isOpen, activeIndex]);

  const handleKeyDown = (event) => {
    if (disabled) return;
    const { key } = event;

    if (!isOpen) {
      if (key === "ArrowDown" || key === "ArrowUp" || key === "Enter" || key === " ") {
        event.preventDefault();
        openMenu();
      }
      return;
    }

    if (key === "Escape") {
      event.preventDefault();
      closeMenu(true);
      return;
    }
    if (key === "Tab") {
      closeMenu(false);
      return;
    }
    if (key === "ArrowDown" || key === "ArrowUp") {
      event.preventDefault();
      const step = key === "ArrowDown" ? 1 : -1;
      setActiveIndex((current) => {
        const next = current + step;
        if (next < 0) return options.length - 1;
        if (next >= options.length) return 0;
        return next;
      });
      return;
    }
    if (key === "Home") {
      event.preventDefault();
      setActiveIndex(0);
      return;
    }
    if (key === "End") {
      event.preventDefault();
      setActiveIndex(options.length - 1);
      return;
    }
    if (key === "Enter" || key === " ") {
      event.preventDefault();
      commit(activeIndex);
    }
  };

  return (
    <div ref={selectRef} className="select-wrap">
      <button
        ref={buttonRef}
        type="button"
        id={buttonId}
        className={`ctrl-select custom-select-button ${className}`}
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={isOpen}
        aria-controls={isOpen ? menuId : undefined}
        aria-activedescendant={
          isOpen && activeIndex >= 0 ? `${menuId}-option-${activeIndex}` : undefined
        }
        disabled={disabled}
        onClick={toggleMenu}
        onKeyDown={handleKeyDown}
      >
        <span className="select-value">{selectedOption?.label || placeholder}</span>
        <ChevronDownIcon className={isOpen ? "is-open" : ""} />
      </button>

      {isOpen && (
        <div
          ref={menuRef}
          id={menuId}
          className={`select-menu${openUp ? " is-up" : ""}${alignEnd ? " align-end" : ""}`}
          role="listbox"
          aria-labelledby={buttonId}
        >
          {options.map((option, index) => {
            const isSelected = option.value === value;
            return (
              <button
                type="button"
                id={`${menuId}-option-${index}`}
                role="option"
                aria-selected={isSelected}
                data-active={index === activeIndex ? "true" : undefined}
                tabIndex={-1}
                className="select-option"
                key={option.value}
                onMouseEnter={() => setActiveIndex(index)}
                onClick={() => commit(index)}
              >
                <span className="select-option-label">{option.label}</span>
                {isSelected && <CheckIcon />}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
