import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
// Theme CSS must come AFTER App's own `@local/slidekit/style.css` import so
// the bridge overrides in app.css win at equal specificity in dev and build.
import "../theme/tokens.css";
import "../theme/app.css";
import "../theme/glass.css";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
