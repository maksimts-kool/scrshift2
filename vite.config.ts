import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// The website (deployed on Vercel). Real time talks to the SCR Shift Helper
// on http://127.0.0.1:8788 (helper/), which only accepts this dev server's
// origin in its debug builds, so keep the port.
export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    strictPort: true,
    watch: {
      // the helper is a separate Rust app
      ignored: ["**/helper/**"],
    },
  },
});
