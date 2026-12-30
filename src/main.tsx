import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./index.css";
import "./styles/themes.css";
import { applyUiTheme } from "./lib/themeEngine";
import { loadSavedThemeId } from "./lib/themes";
import { App } from "./App";
import { ErrorBoundary } from "./components/ErrorBoundary";

applyUiTheme(loadSavedThemeId());

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </StrictMode>,
);
