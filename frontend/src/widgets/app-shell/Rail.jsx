import { NavLink } from "react-router-dom";
import { AudioLines, ListMusic, SlidersHorizontal } from "lucide-react";
import { BrandIcon } from "../../shared/ui";
import "./rail.css";

const navClass = ({ isActive }) => `rail-btn${isActive ? " is-current" : ""}`;

/** 64px icon rail: identity, two destinations, one panel toggle. */
export function Rail({ queueOpen, onToggleQueue }) {
  return (
    <nav className="rail" aria-label="Main navigation">
      <span className="rail-logo" aria-hidden="true">
        <BrandIcon />
      </span>

      <NavLink className={navClass} to="/library" title="Now playing" aria-label="Now playing">
        <AudioLines size={18} strokeWidth={1.8} />
      </NavLink>

      <button
        type="button"
        className={`rail-btn${queueOpen ? " is-on" : ""}`}
        onClick={onToggleQueue}
        aria-pressed={queueOpen}
        aria-label="Chapters panel"
        title="Chapters (Q)"
      >
        <ListMusic size={18} strokeWidth={1.8} />
      </button>

      <span className="rail-spacer" />

      <NavLink className={navClass} to="/admin" title="Manage stories" aria-label="Manage stories">
        <SlidersHorizontal size={18} strokeWidth={1.8} />
      </NavLink>
    </nav>
  );
}
