import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// The desktop app (Tauri) loads this dev server in `npm run app` and the
// built `dist/` in release builds. https://v2.tauri.app/start/frontend/vite/
const host = process.env.TAURI_DEV_HOST;

export default defineConfig({
  plugins: [react()],
  // keep Rust compile errors visible in the terminal
  clearScreen: false,
  server: {
    port: 5173,
    // Tauri expects this exact port (tauri.conf.json devUrl)
    strictPort: true,
    host: host || false,
    hmr: host ? { protocol: "ws", host, port: 5174 } : undefined,
    watch: {
      // the Rust side rebuilds on its own
      ignored: ["**/src-tauri/**"],
    },
  },
  envPrefix: ["VITE_", "TAURI_ENV_"],
  build: {
    // Tauri uses Chromium on Windows and WebKit on macOS and Linux
    target: process.env.TAURI_ENV_PLATFORM === "windows" ? "chrome105" : "safari15",
    minify: process.env.TAURI_ENV_DEBUG ? false : "oxc",
    sourcemap: !!process.env.TAURI_ENV_DEBUG,
  },
});
