import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./index.css";
import App from "./app/App";
import { AppProviders } from "./app/providers";
import { initStore } from "./features/settings";

// saved progress is read before the first render, so a reopened shift
// starts with the legs already driven
void initStore()
  .catch((e: unknown) => console.warn("saved data unavailable:", e))
  .then(() => {
    createRoot(document.getElementById("root")!).render(
      <StrictMode>
        <AppProviders>
          <App />
        </AppProviders>
      </StrictMode>,
    );
  });
