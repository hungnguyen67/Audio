import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import { Toaster } from "react-hot-toast";
import "./app/styles/index.css";
import { StoreProvider } from "./app/providers/StoreProvider";
import { App } from "./app/App";

// Safari only paints `:active` on touch when a touch listener exists; the listener
// itself does nothing, it just lets the press states in styles/touch.css show up.
document.addEventListener("touchstart", () => {}, { passive: true });

createRoot(document.getElementById("root")).render(
  <StrictMode>
    <StoreProvider>
      <BrowserRouter>
        <App />
      </BrowserRouter>
      <Toaster position="top-right" reverseOrder={false} />
    </StoreProvider>
  </StrictMode>,
);
