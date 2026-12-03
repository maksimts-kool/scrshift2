// Builds the portable companion for non-dev users: the running Node binary
// plus the realtime scripts (no npm dependencies) and a launcher — download,
// unpack, run; no git/npm/Node install needed. Builds for the OS it runs on:
//
//   on Windows:  npm run package:companion  ->  dist-companion/SCR-Companion.zip
//                (node.exe + Start Companion.bat)
//   on Linux:    npm run package:companion  ->  dist-companion/SCR-Companion-linux.tar.gz
//                (start-companion.sh on the system's Node.js; reads Sober's
//                Roblox log). Distro Node builds link libnode dynamically and
//                don't travel, so no runtime is bundled unless COMPANION_NODE
//                points at a self-contained one (the official nodejs.org
//                linux-x64 binary).
//
// Both are published as GitHub release assets; the site's real-time banner
// links to .../releases/latest/download/<that name> (picked by the visitor's
// OS), so keep the file names stable when uploading new versions.
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const out = path.join(root, "dist-companion");
const app = path.join(out, "SCR-Companion");
const companion = path.join(app, "companion");

fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(companion, { recursive: true });

// no npm dependencies: the companion only reads a local file
for (const f of ["server.mjs", "api.mjs", "roblox-log.mjs"]) {
  fs.copyFileSync(path.join(root, "scripts", "realtime", f), path.join(companion, f));
}

const mb = (p) => (fs.statSync(p).size / 1024 / 1024).toFixed(1);

if (process.platform === "linux") {
  buildLinux();
} else if (process.platform === "win32") {
  buildWindows();
} else {
  console.error(`no portable build for ${process.platform} — run it with \`npm run rt\``);
  process.exit(1);
}

function buildLinux() {
  if (process.env.COMPANION_NODE) {
    const node = path.join(companion, "node");
    fs.copyFileSync(process.env.COMPANION_NODE, node);
    fs.chmodSync(node, 0o755);
  }

  const start = path.join(app, "start-companion.sh");
  fs.writeFileSync(
    start,
    `#!/bin/sh
# SCR real-time companion - keep this running while you play.
here="$(cd "$(dirname "$0")" && pwd)"
node="$here/companion/node"
[ -x "$node" ] || node="$(command -v node || command -v nodejs || true)"
if [ -z "$node" ]; then
  echo "Node.js is needed (version 18 or newer). Install it first, e.g.:"
  echo "  Fedora:        sudo dnf install nodejs"
  echo "  Ubuntu/Debian: sudo apt install nodejs"
  echo "  Arch:          sudo pacman -S nodejs"
  printf "Press Enter to close. "; read -r _
  exit 1
fi
major="$("$node" -p 'process.versions.node.split(".")[0]')"
if [ "$major" -lt 18 ]; then
  echo "Node.js $major is too old - version 18 or newer is needed."
  printf "Press Enter to close. "; read -r _
  exit 1
fi
echo "Starting the SCR real-time companion..."
echo "(It reads the Roblox log on this PC - play SCR on this same PC.)"
echo
exec "$node" "$here/companion/server.mjs"
`,
  );
  fs.chmodSync(start, 0o755);

  fs.writeFileSync(
    path.join(app, "README.txt"),
    `SCR real-time companion (Linux)
===============================

A small local helper for https://scrshift2.vercel.app. It reads the train
announcements SCR writes to the Roblox log on this PC so the shift
generator can follow your driving in real time. No login, nothing leaves
this PC except to the site open in your own browser.

Roblox on Linux = Sober (Flatpak, org.vinegarhq.Sober). Its log lives in
  ~/.var/app/org.vinegarhq.Sober/data/sober/appData/logs
which the companion finds by itself. Anything else (Wine, Vinegar, a
custom location): start it with RT_LOG_DIR=/path/to/Roblox/logs.

Needs Node.js 18 or newer (Fedora: sudo dnf install nodejs,
Ubuntu/Debian: sudo apt install nodejs, Arch: sudo pacman -S nodejs).

How to use
1. Run ./start-companion.sh in a terminal and leave it open
   (or double-click it and choose "Run in terminal").
2. Open https://scrshift2.vercel.app and switch "Real time" on.
   If the browser asks permission to reach local devices, allow it.
3. Join SCR and drive the planned leg. It goes live once your train
   has made its first announcement on the planned route.

Stop: Ctrl+C in the terminal.
Source code: https://github.com/maksimts-kool/scrshift2
`,
  );

  const tgz = path.join(out, "SCR-Companion-linux.tar.gz");
  const res = spawnSync("tar", ["-czf", tgz, "SCR-Companion"], { cwd: out, stdio: "inherit" });
  if (res.status !== 0) {
    console.error("tar step failed");
    process.exit(1);
  }
  console.log(`built ${tgz} (${mb(tgz)} MB)`);
}

function buildWindows() {
// the running Node's own exe becomes the bundled runtime (official,
// Authenticode-signed, works standalone)
fs.copyFileSync(process.execPath, path.join(companion, "node.exe"));

// batch files want CRLF; keep everything ASCII so cmd.exe reads it cleanly
const crlf = (s) => s.replaceAll("\n", "\r\n");

fs.writeFileSync(
  path.join(app, "Start Companion.bat"),
  crlf(`@echo off
title SCR real-time companion
echo Starting the SCR real-time companion...
echo (It reads the Roblox log on this PC - play SCR on this same PC.)
echo.
"%~dp0companion\\node.exe" "%~dp0companion\\server.mjs"
echo.
pause
`),
);

fs.writeFileSync(
  path.join(app, "README.txt"),
  crlf(`SCR real-time companion (Windows)
=================================

A small local helper for https://scrshift2.vercel.app. It reads the train
announcements SCR writes to the Roblox log on this PC
(%LOCALAPPDATA%\\Roblox\\logs) so the shift generator can follow your
driving in real time. No login, nothing leaves this PC except to the site
open in your own browser.

How to use
1. Double-click "Start Companion.bat" and leave the window open.
   (If Windows shows a security warning: More info -> Run anyway.
   The included node.exe is the official Node.js runtime.)
2. Open https://scrshift2.vercel.app and switch "Real time" on.
   If the browser asks permission to reach local devices, allow it.
3. Join SCR and drive the planned leg. It goes live once your train
   has made its first announcement on the planned route.

Stop: close the companion window.
Source code: https://github.com/maksimts-kool/scrshift2
`),
);

// Compress-Archive rather than tar: which tar.exe wins on PATH varies (GNU
// tar has no zip; bsdtar sometimes stores instead of deflating)
const zip = path.join(out, "SCR-Companion.zip");
const res = spawnSync(
  "powershell.exe",
  [
    "-NoProfile",
    "-Command",
    "Compress-Archive -Path 'SCR-Companion' -DestinationPath 'SCR-Companion.zip' -Force",
  ],
  { cwd: out, stdio: "inherit" },
);
if (res.status !== 0) {
  console.error("zip step failed (PowerShell Compress-Archive)");
  process.exit(1);
}

console.log(`built ${zip} (${mb(zip)} MB)`);
}
