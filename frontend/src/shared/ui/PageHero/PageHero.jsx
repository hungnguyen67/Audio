import "../PageLayout/page-layout.css";

export function PageHero({ title, description, actions, children, className = "" }) {
  const classes = ["page-hero", className].filter(Boolean).join(" ");

  return (
    <header className={classes}>
      <div className="page-hero-text">
        <h1 className="hero-title">{title}</h1>
        {description && <p className="hero-sub">{description}</p>}
      </div>
      {actions && <div className="page-hero-actions">{actions}</div>}
      {children && <div className="page-hero-toolbar">{children}</div>}
    </header>
  );
}
