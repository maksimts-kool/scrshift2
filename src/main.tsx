import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./index.css";
import App from "./app/App";
import { AppProviders } from "./app/providers";
import { consumePairingFragment } from "./features/realtime";
import { initStore } from "./features/settings";

// saved progress is read before the first render, so a reopened shift
// starts with the legs already driven
initStore();
// opened from the helper's "Connect website" tray item: keep its token
// and take it out of the address before anything else sees it
consumePairingFragment();
// …also when that link lands in a tab that already shows the site
window.addEventListener("hashchange", () => consumePairingFragment());

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <AppProviders>
      <App />
    </AppProviders>
  </StrictMode>,
);
