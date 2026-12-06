// Single source of truth for companion release metadata: reads the version
// directly from companion/internal/version/version.go.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const GO_VERSION_FILE = path.join(root, "companion", "internal", "version", "version.go");

export function readCompanionVersion() {
  const src = fs.readFileSync(GO_VERSION_FILE, "utf8");
  const m = src.match(/var Version = "([^"]+)"/);
  if (!m) throw new Error(`couldn't find Version in ${GO_VERSION_FILE}`);
  return m[1];
}

export const PLATFORMS = {
  windows: {
    label: "Windows",
    files: (v) => [`SCR-Companion-v${v}-windows-setup.exe`, `SCR-Companion-v${v}-windows.exe`],
  },
  linux: {
    label: "Linux",
    files: (v) => [`SCR-Companion-v${v}-linux-x86_64.rpm`, `SCR-Companion-v${v}-linux-amd64.deb`],
  },
};
