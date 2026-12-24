import { useEffect, useRef, useState } from "react";
import { ChevronDown, LogOut, Settings, UserRound } from "lucide-react";
import { toast } from "../../shared/ui";
import "./user-menu.css";

const UNAVAILABLE = [
  { label: "Profile & account", icon: UserRound },
  { label: "Studio settings", icon: Settings },
];

export function UserMenu() {
  const [open, setOpen] = useState(false);
  const boxRef = useRef(null);

  useEffect(() => {
    if (!open) return undefined;
    const onPointerDown = (event) => {
      if (!boxRef.current?.contains(event.target)) setOpen(false);
    };
    const onKeyDown = (event) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  const unavailable = (feature) => {
    setOpen(false);
    toast.info(feature, "This feature is not available yet.");
  };

  return (
    <div className="user-menu" ref={boxRef}>
      <button
        type="button"
        className="user-trigger"
        aria-label="Open the account menu"
        aria-expanded={open}
        aria-haspopup="true"
        onClick={() => setOpen((value) => !value)}
      >
        <span className="user-avatar" aria-hidden="true">
          HN
        </span>
        <span className="user-who">
          <b>Hung Nguyen</b>
          <span>Admin</span>
        </span>
        <ChevronDown className={`user-chevron${open ? " is-open" : ""}`} size={15} aria-hidden="true" />
      </button>

      {open && (
        <div className="user-pop" role="menu" aria-label="Account menu">
          <div className="user-pop-head">
            <span className="user-avatar" aria-hidden="true">
              HN
            </span>
            <span className="user-pop-id">
              <b>Hung Nguyen</b>
              <span>hung.audio@gmail.com</span>
            </span>
          </div>

          <div className="user-pop-group">
            {UNAVAILABLE.map(({ label, icon: Icon }) => (
              <button
                key={label}
                type="button"
                role="menuitem"
                className="user-pop-item"
                onClick={() => unavailable(label)}
              >
                <Icon size={15} strokeWidth={1.7} aria-hidden="true" />
                {label}
              </button>
            ))}
          </div>

          <div className="user-pop-group is-foot">
            <button
              type="button"
              role="menuitem"
              className="user-pop-item is-danger"
              onClick={() => unavailable("Sign out")}
            >
              <LogOut size={15} strokeWidth={1.7} aria-hidden="true" />
              Sign out
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
