import { Bell } from "lucide-react";
import { toast } from "../../shared/ui";

export function NotificationsButton() {
  return (
    <button
      type="button"
      className="admin-notifications-button"
      aria-label="System notifications"
      onClick={() => toast.info("Notifications", "You have no new notifications.")}
    >
      <Bell size={20} strokeWidth={1.8} aria-hidden="true" />
      <span className="admin-notification-indicator" aria-hidden="true" />
    </button>
  );
}
