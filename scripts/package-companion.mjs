// Builds the portable companion for non-dev users: the realtime scripts (no
// npm dependencies), a tray front end and a launcher — download, unpack, run;
// no git/npm install needed.
//
//   npm run package:companion                      the OS it runs on
//   npm run package:companion -- windows linux     those platforms
//
//   windows -> dist-companion/SCR-Companion-v<version>-windows.zip
//              (node.exe + tray.ps1, started by Start Companion.bat). On
//              Windows the running node.exe is bundled; elsewhere the official
//              one for this Node version is downloaded from nodejs.org (checked
//              against its SHASUMS256.txt, cached in ~/.cache/scr-companion),
//              or taken from COMPANION_WIN_NODE.
//   linux   -> dist-companion/SCR-Companion-v<version>-linux.tar.gz
//              (tray.py, started by start-companion.sh, on the system's
//              Node.js; reads Sober's Roblox log). Distro Node builds link
//              libnode dynamically and don't travel, so no runtime is
//              bundled unless COMPANION_NODE points at a self-contained one
//              (the official nodejs.org linux-x64 binary). Needs tar, so it
//              builds on Linux (or macOS).
//
// `npm run release` runs this and publishes the archives as a GitHub release
// tagged companion-v<COMPANION_VERSION> (realtime/version.mjs).
import { spawnSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import zlib from "node:zlib";
import { COMPANION_VERSION, PLATFORMS, archiveName } from "./realtime/version.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const realtime = path.join(root, "scripts", "realtime");
const out = path.join(root, "dist-companion");
const SITE = "https://scrshift2.vercel.app";

const mb = (p) => (fs.statSync(p).size / 1024 / 1024).toFixed(1);
const fail = (msg) => {
  console.error(msg);
  process.exit(1);
};

const hostPlatform = { win32: "windows", linux: "linux" }[process.platform];
const wanted = process.argv.slice(2).map((a) => a.toLowerCase());
const platforms = wanted.length ? wanted : hostPlatform ? [hostPlatform] : [];
if (!platforms.length) fail(`no portable build for ${process.platform} — pass a platform: ${Object.keys(PLATFORMS).join(", ")}`);
for (const p of platforms) {
  if (!PLATFORMS[p]) fail(`unknown platform "${p}" — use ${Object.keys(PLATFORMS).join(", ")}`);
}
if (platforms.includes("linux") && process.platform === "win32") {
  fail("the Linux build needs tar with Unix permissions: build it on Linux");
}

function buildLinux(app, companion, tgz) {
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

  const res = spawnSync("tar", ["-czf", tgz, "SCR-Companion"], { cwd: path.dirname(app), stdio: "inherit" });
  if (res.status !== 0) fail("tar step failed");
}

async function buildWindows(app, companion, zip) {
  // the bundled runtime: official, Authenticode-signed node.exe
  fs.copyFileSync(await windowsNode(), path.join(companion, "node.exe"));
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

  writeZip(zip, path.dirname(app), "SCR-Companion");
}

/** path of an official Windows node.exe to bundle */
async function windowsNode() {
  if (process.env.COMPANION_WIN_NODE) return process.env.COMPANION_WIN_NODE;
  if (process.platform === "win32") return process.execPath;
  const version = process.version; // same Node the build runs on
  const cacheDir = path.join(process.env.XDG_CACHE_HOME || path.join(os.homedir(), ".cache"), "scr-companion");
  const cached = path.join(cacheDir, `node-${version}-win-x64.exe`);
  if (fs.existsSync(cached)) return cached;

  const base = `https://nodejs.org/dist/${version}`;
  console.log(`downloading ${base}/win-x64/node.exe ...`);
  const get = async (url) => {
    const res = await fetch(url);
    if (!res.ok) fail(`couldn't download ${url}: HTTP ${res.status}`);
    return Buffer.from(await res.arrayBuffer());
  };
  const sums = (await get(`${base}/SHASUMS256.txt`)).toString("utf8");
  const want = sums.match(/^([0-9a-f]{64})\s+win-x64\/node\.exe$/m)?.[1];
  if (!want) fail(`no win-x64/node.exe checksum in ${base}/SHASUMS256.txt`);
  const exe = await get(`${base}/win-x64/node.exe`);
  const got = crypto.createHash("sha256").update(exe).digest("hex");
  if (got !== want) fail(`node.exe checksum mismatch (expected ${want}, got ${got})`);
  fs.mkdirSync(cacheDir, { recursive: true });
  fs.writeFileSync(cached, exe);
  return cached;
}

// ---------- a small deflate zip writer (works the same on every OS) ----------

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc32(buf) {
  let c = 0xffffffff;
  for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** zips `cwd/dir` (recursively) into `file`, paths starting with `dir/` */
function writeZip(file, cwd, dir) {
  const entries = [];
  const walk = (rel) => {
    entries.push({ name: `${rel}/`, data: null });
    for (const d of fs.readdirSync(path.join(cwd, rel), { withFileTypes: true })) {
      const r = `${rel}/${d.name}`;
      if (d.isDirectory()) walk(r);
      else entries.push({ name: r, data: fs.readFileSync(path.join(cwd, r)) });
    }
  };
  walk(dir);

  const now = new Date();
  const dosTime = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1);
  const dosDate = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();
  const parts = [];
  const central = [];
  let offset = 0;
  for (const e of entries) {
    const name = Buffer.from(e.name, "utf8");
    const raw = e.data ?? Buffer.alloc(0);
    const body = e.data ? zlib.deflateRawSync(raw, { level: 9 }) : raw;
    const method = e.data ? 8 : 0;
    const crc = crc32(raw);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4); // version needed
    local.writeUInt16LE(0x0800, 6); // UTF-8 names
    local.writeUInt16LE(method, 8);
    local.writeUInt16LE(dosTime, 10);
    local.writeUInt16LE(dosDate, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(body.length, 18);
    local.writeUInt32LE(raw.length, 22);
    local.writeUInt16LE(name.length, 26);
    parts.push(local, name, body);

    const cen = Buffer.alloc(46);
    cen.writeUInt32LE(0x02014b50, 0);
    cen.writeUInt16LE(20, 4); // made by
    cen.writeUInt16LE(20, 6);
    cen.writeUInt16LE(0x0800, 8);
    cen.writeUInt16LE(method, 10);
    cen.writeUInt16LE(dosTime, 12);
    cen.writeUInt16LE(dosDate, 14);
    cen.writeUInt32LE(crc, 16);
    cen.writeUInt32LE(body.length, 20);
    cen.writeUInt32LE(raw.length, 24);
    cen.writeUInt16LE(name.length, 28);
    cen.writeUInt32LE(e.data ? 0 : 0x10, 38); // directory attribute
    cen.writeUInt32LE(offset, 42);
    central.push(cen, name);
    offset += local.length + name.length + body.length;
  }
  const cdSize = central.reduce((n, b) => n + b.length, 0);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(cdSize, 12);
  end.writeUInt32LE(offset, 16);
  fs.writeFileSync(file, Buffer.concat([...parts, ...central, end]));
}

// ---------- build ----------

fs.rmSync(out, { recursive: true, force: true });
for (const p of platforms) {
  // each platform gets its own staging folder; the archive holds SCR-Companion/
  const app = path.join(out, p, "SCR-Companion");
  const companion = path.join(app, "companion");
  fs.mkdirSync(companion, { recursive: true });
  // no npm dependencies: the companion only reads a local file
  for (const f of ["server.mjs", "api.mjs", "roblox-log.mjs", "applog.mjs", "updates.mjs", "version.mjs"]) {
    fs.copyFileSync(path.join(realtime, f), path.join(companion, f));
  }
  const archive = path.join(out, archiveName(p));
  if (p === "linux") buildLinux(app, companion, archive);
  else await buildWindows(app, companion, archive);
  console.log(`built ${path.relative(root, archive)} (${mb(archive)} MB), companion v${COMPANION_VERSION}`);
}
