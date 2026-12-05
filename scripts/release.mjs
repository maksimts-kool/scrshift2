#!/usr/bin/env node
// One-command app release:
//
//   npm run release                    release the version in package.json if it
//                                      isn't out yet, else the next minor one
//                                      (3.0 -> 3.1)
//   npm run release -- 3.2             release that version
//   npm run release -- --major         next major version (3.1 -> 4.0)
//
//   --notes "text"                     release notes (default: commit subjects
//                                      since the last release)
//   --dry-run                          check and show what would happen; changes
//                                      nothing in git or on GitHub
//   --skip-tests                       don't run the tests first
//
// Versions have two parts, MAJOR.MINOR ("3.1"): that's the tag (v3.1), the
// release name and what the app shows. npm, Cargo and Tauri only accept
// three-part versions, so the files carry it as MAJOR.MINOR.0.
//
// It sets the version in package.json (tauri.conf.json reads it from there)
// and src-tauri/Cargo.toml, runs the tests and the route-data check, commits
// "Release vX.Y.Z", tags vX.Y.Z with the notes and pushes both. The push
// starts .github/workflows/release.yml, which builds the app for Windows,
// Linux and macOS, signs the updates and publishes the GitHub release that
// the in-app updater reads. Needs a clean working tree on main, up to date
// with origin, and the GitHub CLI (`gh`) signed in.
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

// rustup puts cargo in ~/.cargo/bin, which a shell only has on PATH once
// ~/.cargo/env is sourced: add it, so the Rust tests run either way
{
  const cargoBin = path.join(process.env.CARGO_HOME || path.join(os.homedir(), ".cargo"), "bin");
  const dirs = (process.env.PATH ?? "").split(path.delimiter);
  if (fs.existsSync(cargoBin) && !dirs.includes(cargoBin)) {
    process.env.PATH = [...dirs, cargoBin].join(path.delimiter);
  }
}

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const BRANCH = "main";
const files = {
  pkg: path.join(root, "package.json"),
  lock: path.join(root, "package-lock.json"),
  cargo: path.join(root, "src-tauri", "Cargo.toml"),
  cargoLock: path.join(root, "src-tauri", "Cargo.lock"),
};

// ---------- arguments ----------

const args = process.argv.slice(2);
const flag = (name) => {
  const i = args.indexOf(name);
  if (i < 0) return false;
  args.splice(i, 1);
  return true;
};
const option = (name) => {
  const i = args.indexOf(name);
  if (i < 0) return null;
  const v = args[i + 1];
  if (v == null || v.startsWith("--")) die(`${name} needs a value`);
  args.splice(i, 2);
  return v;
};
const dryRun = flag("--dry-run");
const skipTests = flag("--skip-tests");
const major = flag("--major");
const notesArg = option("--notes");
const unknown = args.filter((a) => a.startsWith("--"));
if (unknown.length) die(`unknown option ${unknown.join(" ")}`);
if (args.length > 1) die(`one version at most, got ${args.join(" ")}`);

// ---------- helpers ----------

function die(msg) {
  console.error(`release: ${msg}`);
  process.exit(1);
}

/** runs a command, returns trimmed stdout; dies on failure unless `ok` */
function sh(cmd, cmdArgs, { ok = false, show = false } = {}) {
  const res = spawnSync(cmd, cmdArgs, {
    cwd: root,
    encoding: "utf8",
    stdio: show ? "inherit" : ["ignore", "pipe", "pipe"],
    shell: process.platform === "win32" && (cmd === "npm" || cmd === "npx"),
  });
  if (res.error) {
    if (ok) return null;
    die(`couldn't run ${cmd}: ${res.error.message}`);
  }
  if (res.status !== 0) {
    if (ok) return null;
    die(`${cmd} ${cmdArgs.join(" ")} failed${res.stderr ? `:\n${res.stderr.trim()}` : ""}`);
  }
  return (res.stdout ?? "").trim();
}

const step = (msg) => console.log(`\n> ${msg}`);
/** what releases are called: MAJOR.MINOR */
const VERSION = /^\d+\.\d+$/;
/** how package.json / Cargo.toml carry a version: MAJOR.MINOR.0 */
const FILE_VERSION = /^(\d+\.\d+)\.0$/;
const parse = (v) => v.split(".").map(Number);
const compare = (a, b) => {
  const [pa, pb] = [parse(a), parse(b)];
  for (let i = 0; i < 2; i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d) return Math.sign(d);
  }
  return 0;
};
const tagOf = (v) => `v${v}`;

// ---------- checks ----------

step("Checking git and GitHub");
if (sh("gh", ["auth", "status"], { ok: true }) == null) die("the GitHub CLI isn't signed in: run `gh auth login`");
const branch = sh("git", ["rev-parse", "--abbrev-ref", "HEAD"]);
if (branch !== BRANCH && !dryRun) die(`on branch ${branch}: switch to ${BRANCH} first`);
if (sh("git", ["status", "--porcelain"]) && !dryRun) {
  die("the working tree has uncommitted changes: commit or stash them first");
}
sh("git", ["fetch", "--tags", "--quiet", "origin"]);
const behind = sh("git", ["rev-list", "--count", `HEAD..origin/${BRANCH}`], { ok: true });
if (behind && behind !== "0" && !dryRun) die(`${BRANCH} is ${behind} commit(s) behind origin: pull first`);

const released = sh("git", ["tag", "--list", "v*"])
  .split("\n")
  .map((t) => t.replace(/^v/, ""))
  .filter((v) => VERSION.test(v))
  .sort(compare);
const lastReleased = released.at(-1) ?? null;

// ---------- version ----------

const pkg = JSON.parse(fs.readFileSync(files.pkg, "utf8"));
const current = FILE_VERSION.exec(pkg.version)?.[1];
if (!current) die(`package.json version "${pkg.version}" should be MAJOR.MINOR.0`);

let version = args[0]?.replace(/^v/, "") ?? null;
if (version) {
  if (!VERSION.test(version)) die(`versions have two parts, like 3.1 (got ${version})`);
} else {
  const base = lastReleased && compare(lastReleased, current) > 0 ? lastReleased : current;
  const unreleased = !released.includes(current) && base === current;
  const [ma, mi] = parse(base);
  if (major) version = `${ma + 1}.0`;
  else if (unreleased) version = current; // set by hand, not out yet
  else version = `${ma}.${mi + 1}`;
}
const fileVersion = `${version}.0`;
if (released.includes(version)) die(`${tagOf(version)} already exists`);
if (lastReleased && compare(version, lastReleased) <= 0) {
  die(`v${version} isn't newer than the last release, v${lastReleased}`);
}
const tag = tagOf(version);
console.log(`  release v${version}, tag ${tag}${lastReleased ? ` (last: v${lastReleased})` : ""}`);

// ---------- notes ----------

let notes = notesArg;
if (!notes) {
  const range = lastReleased ? [`${tagOf(lastReleased)}..HEAD`] : ["-n", "30", "HEAD"];
  const subjects = (sh("git", ["log", "--no-merges", "--format=%s", ...range], { ok: true }) ?? "")
    .split("\n")
    .filter((s) => s && !/^Release (companion )?v/.test(s));
  notes = subjects.length ? subjects.map((s) => `- ${s}`).join("\n") : "- Maintenance release";
}

// ---------- version files ----------

/** every file this release changes, as it was, so any failure puts it back */
const originals = new Map();
let committed = false;
process.on("exit", () => {
  if (committed) return;
  for (const [file, text] of originals) fs.writeFileSync(file, text);
});
function rewrite(file, edit) {
  if (!fs.existsSync(file)) return;
  const before = fs.readFileSync(file, "utf8");
  const after = edit(before);
  if (after === before) return;
  if (!originals.has(file)) originals.set(file, before);
  fs.writeFileSync(file, after);
}

if (version !== current) {
  step(`Setting the version to ${version}`);
  rewrite(files.pkg, (t) => t.replace(/("version":\s*)"[^"]*"/, `$1"${fileVersion}"`));
  // the lock file repeats the root package's version twice
  rewrite(files.lock, (t) => {
    const lock = JSON.parse(t);
    lock.version = fileVersion;
    if (lock.packages?.[""]) lock.packages[""].version = fileVersion;
    return `${JSON.stringify(lock, null, 2)}\n`;
  });
  rewrite(files.cargo, (t) => t.replace(/^(version\s*=\s*)"[^"]*"/m, `$1"${fileVersion}"`));
  rewrite(files.cargoLock, (t) =>
    t.replace(/(\[\[package\]\]\nname = "scrshift2"\nversion = )"[^"]*"/, `$1"${fileVersion}"`),
  );
}

// ---------- checks before tagging ----------

step("Checking the route data");
sh(process.execPath, [path.join(root, "scripts", "package-data.mjs")], { show: true });

if (!skipTests) {
  step("Running tests");
  sh("npm", ["test", "--silent"], { show: true });
}

if (dryRun) {
  console.log(`\nDry run: would commit "Release v${version}", tag ${tag}, and push.`);
  console.log("GitHub Actions would then build Windows, Linux and macOS and publish with notes:\n");
  console.log(notes);
  process.exit(0);
}

// ---------- commit, tag, push ----------

step(`Committing and tagging ${tag}`);
if (originals.size) {
  sh("git", ["add", ...originals.keys()]);
  sh("git", ["commit", "--quiet", "-m", `Release v${version}`]);
}
committed = true;
// the tag message becomes the release notes (release.yml reads it)
sh("git", ["tag", "-a", tag, "-m", `v${version}\n\n${notes}`]);

step("Pushing");
sh("git", ["push", "--quiet", "origin", BRANCH, tag], { show: true });

const repo = sh("gh", ["repo", "view", "--json", "nameWithOwner", "-q", ".nameWithOwner"], { ok: true });
console.log(
  `\nTagged ${tag}. GitHub Actions is building the app now; the release appears when every platform is done` +
    (repo ? `:\n  https://github.com/${repo}/actions` : "."),
);
