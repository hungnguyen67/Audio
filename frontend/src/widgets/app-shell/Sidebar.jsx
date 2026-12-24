import { NavLink } from "react-router-dom";
import { useSelector } from "react-redux";
import { Library, ListMusic } from "lucide-react";
import { selectStories } from "../../entities/story";
import { UserMenu } from "./UserMenu";
import "./sidebar.css";

const NAV = [
  { to: "/library", label: "Library", icon: Library, count: true },
  { to: "/admin", label: "Manage stories", icon: ListMusic },
];

export function Sidebar() {
  const stories = useSelector(selectStories);

  return (
    <aside className="sidebar">
      <div className="sb-brand">
        <span className="brand-mark" aria-hidden="true">
          AS
        </span>
        <span className="brand-text">
          <b>Audio Story</b>
          <span>STUDIO</span>
        </span>
      </div>

      <nav className="sb-nav" aria-label="Workspace">
        <p className="nav-label">Workspace</p>
        {NAV.map(({ to, label, icon: Icon, count }) => (
          <NavLink key={to} to={to} className="nav-item" title={label}>
            <Icon size={17} strokeWidth={1.7} aria-hidden="true" />
            <span className="nav-text">{label}</span>
            {count && <span className="nav-count">{stories.length}</span>}
          </NavLink>
        ))}
      </nav>

      <div className="sb-foot">
        <UserMenu />
      </div>
    </aside>
  );
}
