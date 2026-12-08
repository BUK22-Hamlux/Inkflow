import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./index.css";
import "./styles/themes.css";
import "./styles/editor.css";
import "./styles/print.css";
import App from "./App.jsx";
import { registerServiceWorker } from "./pwa/registerServiceWorker.js";

registerServiceWorker();

createRoot(document.getElementById("root")).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
