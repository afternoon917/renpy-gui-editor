import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./index.css";
import "./styles/themes.css";
import "./styles/motion.css";
import { applyMotionLevel } from "./lib/motion";
import { applyUiTheme } from "./lib/themeEngine";
import { loadSavedThemeId } from "./lib/themes";
import { App } from "./App";
import { ErrorBoundary } from "./components/ErrorBoundary";

const savedTheme = loadSavedThemeId();
applyMotionLevel(savedTheme);
applyUiTheme(savedTheme);

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </StrictMode>,
);
