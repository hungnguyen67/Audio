import "../PageLayout/page-layout.css";

export function PageHero({ title, description, actions, className = "" }) {
  const classes = ["page-hero", className].filter(Boolean).join(" ");

  return (
    <header className={classes}>
      <div>
        <h1 className="hero-title">{title}</h1>
        <p className="hero-sub">{description}</p>
      </div>
      {actions}
    </header>
  );
}
