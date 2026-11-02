import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import { Toaster } from "react-hot-toast";
import "./app/styles/index.css";
import { StoreProvider } from "./app/providers/StoreProvider";
import { App } from "./app/App";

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
