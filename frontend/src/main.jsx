import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./app/styles/index.css";
import { StoriesProvider } from "./entities/story";
import { ToastHost } from "./shared/ui";
import { App } from "./app/App";
import { DocumentHead } from "./app/DocumentHead";

// Safari only paints `:active` on touch when a touch listener exists; the listener
// itself does nothing, it just lets the press states in styles/touch.css show up.
document.addEventListener("touchstart", () => {}, { passive: true });

createRoot(document.getElementById("root")).render(
  <StrictMode>
    <DocumentHead />
    <StoriesProvider>
      <App />
      <ToastHost />
    </StoriesProvider>
  </StrictMode>,
);
