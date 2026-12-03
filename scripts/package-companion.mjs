// Builds the portable companion for non-dev users: the realtime scripts (no
// npm dependencies), a tray front end and a launcher — download, unpack, run;
// no git/npm install needed. Builds for the OS it runs on:
//
//   on Windows:  npm run package:companion  ->  dist-companion/SCR-Companion.zip
//                (node.exe + tray.ps1, started by Start Companion.bat)
//   on Linux:    npm run package:companion  ->  dist-companion/SCR-Companion-linux.tar.gz
//                (tray.py, started by start-companion.sh, on the system's
//                Node.js; reads Sober's Roblox log). Distro Node builds link
//                libnode dynamically and don't travel, so no runtime is
//                bundled unless COMPANION_NODE points at a self-contained one
//                (the official nodejs.org linux-x64 binary).
//
// Both are published as GitHub release assets; the site's real-time banner
// links to .../releases/latest/download/<that name> (picked by the visitor's
// OS), so keep the file names stable when uploading new versions. Tag each
// release companion-v<COMPANION_VERSION> (realtime/version.mjs): the tray's
// update check looks for the newest such tag.
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { COMPANION_VERSION } from "./realtime/version.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const realtime = path.join(root, "scripts", "realtime");
const out = path.join(root, "dist-companion");
const app = path.join(out, "SCR-Companion");
const companion = path.join(app, "companion");
const SITE = "https://scrshift2.vercel.app";

fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(companion, { recursive: true });

// no npm dependencies: the companion only reads a local file
for (const f of ["server.mjs", "api.mjs", "roblox-log.mjs", "applog.mjs", "updates.mjs", "version.mjs"]) {
  fs.copyFileSync(path.join(realtime, f), path.join(companion, f));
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
  fs.copyFileSync(path.join(realtime, "tray.py"), path.join(companion, "tray.py"));

  const start = path.join(app, "start-companion.sh");
  fs.writeFileSync(
    start,
    `#!/bin/sh
# SCR real-time companion. Shows up as a tray icon (right-click it to quit);
# on a desktop without a tray it runs in a terminal window instead.
here="$(cd "$(dirname "$0")" && pwd)"

# double-clicked from a file manager there's no terminal to print to
fail() {
  echo "$1"
  if [ ! -t 1 ]; then
    if command -v kdialog >/dev/null 2>&1; then kdialog --title "SCR companion" --error "$1"
    elif command -v zenity >/dev/null 2>&1; then zenity --error --title="SCR companion" --text="$1"
    elif command -v notify-send >/dev/null 2>&1; then notify-send "SCR companion" "$1"
    fi
  else
    printf "Press Enter to close. "; read -r _
  fi
  exit 1
}

node="$here/companion/node"
[ -x "$node" ] || node="$(command -v node || command -v nodejs || true)"
[ -n "$node" ] || fail "Node.js is needed (version 18 or newer). Install it first:
  Fedora:        sudo dnf install nodejs
  Ubuntu/Debian: sudo apt install nodejs
  Arch:          sudo pacman -S nodejs"
major="$("$node" -p 'process.versions.node.split(".")[0]')"
[ "$major" -ge 18 ] || fail "Node.js $major is too old - version 18 or newer is needed."

# tray first (python3-gi + a tray host); tray.py exits 3 when there's no tray
if [ -z "$SCR_NO_TRAY" ] && command -v python3 >/dev/null 2>&1 \\
   && python3 -c 'import gi' >/dev/null 2>&1; then
  python3 "$here/companion/tray.py" "$node" "$here/companion/server.mjs"
  code=$?
  [ "$code" -eq 3 ] || exit "$code"
fi

# no tray: run visibly in a terminal, so it can be seen and closed
if [ ! -t 1 ] && [ -z "$SCR_IN_TERMINAL" ]; then
  export SCR_IN_TERMINAL=1 SCR_NO_TRAY=1
  for t in konsole gnome-terminal kgx ptyxis xfce4-terminal x-terminal-emulator xterm; do
    if command -v "$t" >/dev/null 2>&1; then
      case "$t" in
        gnome-terminal|kgx|ptyxis) exec "$t" -- "$0" ;;
        *) exec "$t" -e "$0" ;;
      esac
    fi
  done
fi

echo "Starting the SCR real-time companion..."
echo "(It reads the Roblox log on this PC - play SCR on this same PC.)"
echo "Close this window (or Ctrl+C) to stop it."
echo
exec "$node" "$here/companion/server.mjs"
`,
  );
  fs.chmodSync(start, 0o755);

  fs.writeFileSync(
    path.join(app, "README.txt"),
    `SCR real-time companion v${COMPANION_VERSION} (Linux)
=======================================

A small local helper for ${SITE}. It reads the train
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
1. Run start-companion.sh (double-click it, or ./start-companion.sh).
   A train icon appears in the system tray:
     green = in SCR, real time is live
     amber = waiting for you to join SCR
     red   = a problem (hover it for details)
   Click it to open the site; right-click for the menu: version,
   status, the companion's own log, the Roblox log folder, and
   "Check for updates" (it also checks by itself and tells you
   when a new version is out).
   (GNOME needs the "AppIndicator and KStatusNotifierItem Support"
   extension for tray icons; without a tray it opens a terminal window.)
2. Open ${SITE} and switch "Real time" on.
   If the browser asks permission to reach local devices, allow it.
3. Join SCR and drive the planned leg. It goes live once your train
   has made its first announcement on the planned route.

Stop: right-click the tray icon -> Quit companion.
Starting it again replaces a copy that's already running.
Something wrong? Right-click -> Open companion log
(~/.local/state/scr-companion/companion.log).
Update: download the new version, quit this one, unpack the new one
over (or next to) it and start it.
Source code: https://github.com/maksimts-kool/scrshift2
`,
  );

  const tgz = path.join(out, "SCR-Companion-linux.tar.gz");
  const res = spawnSync("tar", ["-czf", tgz, "SCR-Companion"], { cwd: out, stdio: "inherit" });
  if (res.status !== 0) {
    console.error("tar step failed");
    process.exit(1);
  }
  console.log(`built ${tgz} (${mb(tgz)} MB), companion v${COMPANION_VERSION}`);
}

function buildWindows() {
  // the running Node's own exe becomes the bundled runtime (official,
  // Authenticode-signed, works standalone)
  fs.copyFileSync(process.execPath, path.join(companion, "node.exe"));
  fs.copyFileSync(path.join(realtime, "tray.ps1"), path.join(companion, "tray.ps1"));

  // batch files want CRLF; keep everything ASCII so cmd.exe reads it cleanly
  const crlf = (s) => s.replaceAll("\n", "\r\n");

  fs.writeFileSync(
    path.join(app, "Start Companion.bat"),
    crlf(`@echo off
rem Starts the companion as a tray icon (bottom right; right-click to quit).
start "" powershell.exe -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "%~dp0companion\\tray.ps1"
`),
  );

  fs.writeFileSync(
    path.join(app, "Start Companion (console).bat"),
    crlf(`@echo off
rem Troubleshooting: runs the companion in this window, showing its output.
title SCR real-time companion
echo Starting the SCR real-time companion...
echo (It reads the Roblox log on this PC - play SCR on this same PC.)
echo Close this window to stop it.
echo.
"%~dp0companion\\node.exe" "%~dp0companion\\server.mjs"
echo.
pause
`),
  );

  fs.writeFileSync(
    path.join(app, "README.txt"),
    crlf(`SCR real-time companion v${COMPANION_VERSION} (Windows)
=========================================

A small local helper for ${SITE}. It reads the train
announcements SCR writes to the Roblox log on this PC
(%LOCALAPPDATA%\\Roblox\\logs) so the shift generator can follow your
driving in real time. No login, nothing leaves this PC except to the site
open in your own browser.

How to use
1. Double-click "Start Companion.bat".
   (If Windows shows a security warning: More info -> Run anyway.
   The included node.exe is the official Node.js runtime.)
   A train icon appears in the tray, bottom right (it may be behind
   the ^ arrow):
     green = in SCR, real time is live
     amber = waiting for you to join SCR
     red   = a problem (hover it for details)
   Click it to open the site; right-click for the menu: version,
   status, the companion's own log, the Roblox log folder, and
   "Check for updates" (it also checks by itself and tells you
   when a new version is out).
2. Open ${SITE} and switch "Real time" on.
   If the browser asks permission to reach local devices, allow it.
3. Join SCR and drive the planned leg. It goes live once your train
   has made its first announcement on the planned route.

Stop: right-click the tray icon -> Quit companion.
Starting it again replaces a copy that's already running.
Something wrong? Right-click -> Open companion log
(%LOCALAPPDATA%\\SCR-Companion\\companion.log), or run
"Start Companion (console).bat", which shows what it's doing.
Update: download the new version, quit this one, unpack the new one
over (or next to) it and start it.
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
  console.log(`built ${zip} (${mb(zip)} MB), companion v${COMPANION_VERSION}`);
}
