import "./account-badge.css";

// Static account block, exactly like the design: avatar, name, role. No menu.
export function AccountBadge() {
  return (
    <div className="user-block">
      <span className="user-avatar" aria-hidden="true">
        HN
      </span>
      <span className="user-who">
        <b>Hưng Nguyễn</b>
        <span>Admin</span>
      </span>
    </div>
  );
}
