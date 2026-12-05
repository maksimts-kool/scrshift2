// The companion's own log ("app log"): what it did and what went wrong, one
// timestamped line each, so there's something to look at when the tray icon
// turns red or the site can't find the train. Separate from the Roblox log
// it reads.
//
//   Windows  %LOCALAPPDATA%\SCR-Companion\companion.log
//   macOS    ~/Library/Logs/SCR-Companion/companion.log
//   Linux    $XDG_STATE_HOME/scr-companion/companion.log (~/.local/state/...)
//
// RT_APP_LOG overrides the path. Each start moves the previous run's log to
// companion.old.log, so the file never grows past one session.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

export function defaultAppLogPath(env = process.env, platform = process.platform) {
  if (env.RT_APP_LOG) return env.RT_APP_LOG;
  const home = os.homedir();
  if (platform === "win32") {
    const base = env.LOCALAPPDATA || path.join(home, "AppData", "Local");
    return path.join(base, "SCR-Companion", "companion.log");
  }
  if (platform === "darwin") {
    return path.join(home, "Library", "Logs", "SCR-Companion", "companion.log");
  }
  const base = env.XDG_STATE_HOME || path.join(home, ".local", "state");
  return path.join(base, "scr-companion", "companion.log");
}

/**
 * Returns `log(...)`, which writes a line to the console and the app log.
 * Lines are held in memory until `open()`, which rotates the last run's log
 * away and starts the file — call it once this process owns the port, so a
 * second copy that's about to give up doesn't rotate the running one's log.
 * Never throws: if the file can't be written, it logs to the console only.
 */
export function createAppLog({ file = defaultAppLogPath(), echo = true } = {}) {
  let fd = null;
  let pending = [];

  function write(line) {
    if (fd === null) return;
    try {
      fs.writeSync(fd, line);
    } catch {
      // disk full / file removed: keep running without the log
    }
  }

  function log(...parts) {
    const msg = parts
      .map((p) => (p instanceof Error ? (p.stack ?? p.message) : typeof p === "string" ? p : JSON.stringify(p)))
      .join(" ");
    if (echo) console.log(msg);
    const line = `${new Date().toISOString()}  ${msg}\n`;
    if (pending) pending.push(line);
    else write(line);
  }

  return {
    log,
    /** the log file's path once open() succeeded, else null */
    file: null,
    open() {
      if (!pending) return this.file;
      try {
        fs.mkdirSync(path.dirname(file), { recursive: true });
        const ext = path.extname(file);
        const old = file.slice(0, file.length - ext.length) + ".old" + ext;
        if (fs.existsSync(file)) fs.renameSync(file, old);
        fd = fs.openSync(file, "a");
        this.file = file;
      } catch (e) {
        console.error(`app log disabled (${file}): ${e?.message ?? e}`);
      }
      for (const line of pending) write(line);
      pending = null;
      return this.file;
    },
  };
}
