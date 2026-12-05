import { defineConfig, devices } from "@playwright/test";

/** its own port, so a running `npm run dev` / `npm run app` isn't in the way */
const PORT = Number(process.env.E2E_PORT ?? 5183);

/**
 * UI tests against the Vite dev server. In a plain browser there is no
 * native backend, so tests/e2e/tauri-mock.ts stands in for the Tauri IPC
 * where a test needs the desktop app (real-time mode).
 */
export default defineConfig({
  testDir: "tests/e2e",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? "github" : "list",
  use: {
    baseURL: `http://localhost:${PORT}`,
    trace: "retain-on-failure",
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: {
    command: `npx vite --port ${PORT} --strictPort`,
    url: `http://localhost:${PORT}`,
    reuseExistingServer: false,
    timeout: 60_000,
  },
});
