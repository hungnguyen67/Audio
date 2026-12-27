import { useSyncExternalStore } from "react";
import { X } from "../icons";
import "./toast.css";

/**
 * Notifications are three-line cards in one fixed stack, so the queue is a module-level array read
 * through `useSyncExternalStore`; `toast.success/error/info(...)` can be called from anywhere.
 */
const EXIT_MS = 300;
const LIMIT = 3;

let sequence = 0;
let items = [];
const listeners = new Set();
const emit = () => {
  items = [...items];
  listeners.forEach((listener) => listener());
};
const subscribe = (listener) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

function dismissToast(id) {
  const toastItem = items.find((item) => item.id === id);
  if (!toastItem || !toastItem.visible) return;
  items = items.map((item) => (item.id === id ? { ...item, visible: false } : item));
  emit();
  setTimeout(() => {
    items = items.filter((item) => item.id !== id);
    emit();
  }, EXIT_MS);
}

function push(type, title, description, duration) {
  const id = ++sequence;
  if (items.length >= LIMIT) dismissToast(items[0].id);
  items = [...items, { id, type, title, description, visible: true }];
  emit();
  if (duration > 0) setTimeout(() => dismissToast(id), duration);
  return id;
}

export const toast = {
  success: (title, description, duration = 1000) => push("success", title, description, duration),
  error: (title, description, duration = 1000) => push("error", title, description, duration),
  info: (title, description, duration = 1000) => push("info", title, description, duration),
};

function Toast({ id, title, description, type, visible }) {
  const isSuccess = type === "success";
  const isInfo = type === "info";

  return (
    <div className={`app-toast${visible ? " is-visible" : " is-hidden"}`}>
      <div
        className={`toast-status-icon ${isSuccess ? "is-success" : isInfo ? "is-info" : "is-error"}`}
        aria-hidden="true"
      >
        {isSuccess ? "✓" : isInfo ? "i" : "×"}
      </div>
      <div className="toast-content">
        <p className="toast-title">{title}</p>
        {description && <p className="toast-description">{description}</p>}
      </div>
      <button
        type="button"
        className="toast-close"
        aria-label="Close notification"
        onClick={() => dismissToast(id)}
      >
        <X size={15} strokeWidth={2} />
      </button>
    </div>
  );
}

export function ToastHost() {
  const toasts = useSyncExternalStore(subscribe, () => items);
  return (
    <div className="toast-host" role="status" aria-live="polite">
      {toasts.map((toastItem) => (
        <Toast key={toastItem.id} {...toastItem} />
      ))}
    </div>
  );
}
