// One-command companion release:
//
//   npm run release                    release the version in realtime/version.mjs,
//                                      or the next minor one (2.1 -> 2.2) if that
//                                      is already released
//   npm run release -- 3.0             release that version
//   npm run release -- --major         next major version (2.4 -> 3.0)
//
//   --platforms windows,linux          which builds to publish (default: both)
//   --notes "text"                     release notes (default: commit subjects
//                                      since the last companion release)
//   --draft                            publish as a draft, to check before going live
//   --dry-run                          build and show what would happen; changes
//                                      nothing in git or on GitHub
//   --skip-tests                       don't run `npm test` first
//
// It sets COMPANION_VERSION, runs the tests, builds every platform's archive
// (scripts/package-companion.mjs), commits "Release companion vX.Y", tags
// companion-vX.Y, pushes both, and creates the GitHub release
// "vX.Y (Windows, Linux)" with the archives attached. Needs a clean working
// tree on main, up to date with origin, and the GitHub CLI (`gh`) signed in.
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { COMPANION_VERSION, PLATFORMS } from "./realtime/version.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const versionFile = path.join(root, "scripts", "realtime", "version.mjs");
const goVersionFile = path.join(root, "companion", "internal", "version", "version.go");
const BRANCH = "main";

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
const draft = flag("--draft");
const skipTests = flag("--skip-tests");
const major = flag("--major");
const notesArg = option("--notes");
const platforms = (option("--platforms") ?? Object.keys(PLATFORMS).join(","))
  .split(",")
  .map((p) => p.trim().toLowerCase())
  .filter(Boolean);
for (const p of platforms) {
  if (!PLATFORMS[p]) die(`unknown platform "${p}" (use ${Object.keys(PLATFORMS).join(", ")})`);
}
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
    shell: process.platform === "win32" && cmd === "npm",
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
const parse = (v) => v.split(".").map(Number);
const compare = (a, b) => {
  const [pa, pb] = [parse(a), parse(b)];
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d) return Math.sign(d);
  }
  return 0;
};
const tagOf = (v) => `companion-v${v}`;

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

const released = sh("git", ["tag", "--list", "companion-v*"])
  .split("\n")
  .map((t) => t.replace(/^companion-v/, ""))
  .filter((v) => /^\d+(\.\d+)*$/.test(v))
  .sort(compare);
const lastReleased = released.at(-1) ?? null;

// ---------- version ----------

let version = args[0]?.replace(/^v/, "") ?? null;
if (version) {
  if (!/^\d+\.\d+$/.test(version)) die(`versions have two parts, like 2.1 (got ${version})`);
} else {
  const unreleased =
    /^\d+\.\d+$/.test(COMPANION_VERSION) &&
    !released.includes(COMPANION_VERSION) &&
    (!lastReleased || compare(COMPANION_VERSION, lastReleased) > 0);
  const base = lastReleased && compare(lastReleased, COMPANION_VERSION) > 0 ? lastReleased : COMPANION_VERSION;
  const [ma, mi = 0] = parse(base);
  if (major) version = `${ma + 1}.0`;
  else if (unreleased) version = COMPANION_VERSION; // set by hand, not out yet
  else version = `${ma}.${mi + 1}`;
}
if (released.includes(version)) die(`${tagOf(version)} already exists`);
if (lastReleased && compare(version, lastReleased) <= 0) {
  die(`v${version} isn't newer than the last release, v${lastReleased}`);
}
const tag = tagOf(version);
const title = `v${version} (${Object.keys(PLATFORMS)
  .filter((p) => platforms.includes(p))
  .map((p) => PLATFORMS[p].label)
  .join(", ")})`;
console.log(`  release ${title}, tag ${tag}${lastReleased ? ` (last: v${lastReleased})` : ""}`);

// ---------- notes ----------

let notes = notesArg;
if (!notes) {
  const range = lastReleased ? [`${tagOf(lastReleased)}..HEAD`] : ["-n", "30", "HEAD"];
  const subjects = (sh("git", ["log", "--no-merges", "--format=%s", ...range], { ok: true }) ?? "")
    .split("\n")
    .filter((s) => s && !/^Release companion v/.test(s));
  notes = subjects.length ? subjects.map((s) => `- ${s}`).join("\n") : "- Maintenance release";
}
const downloads = platforms
  .map((p) => `- **${PLATFORMS[p].label}**: ${PLATFORMS[p].files(version).map((f) => `\`${f}\``).join(" / ")}`)
  .join("\n");
const body = `${notes}\n\n### Download\n${downloads}\n\n- **Windows**: run the installer (\`-windows-setup.exe\`) or the standalone \`.exe\`.\n- **Linux**: install the \`.rpm\` (Fedora / openSUSE) or \`.deb\` (Ubuntu / Debian) package and launch **SCR Companion** from your Applications menu.`;

// ---------- build ----------

// until the release commit exists, any exit puts version files back as they were
const originalVersionFile = fs.readFileSync(versionFile, "utf8");
const originalGoVersionFile = fs.readFileSync(goVersionFile, "utf8");
let keepVersionFile = false;
process.on("exit", () => {
  if (!keepVersionFile) {
    if (fs.readFileSync(versionFile, "utf8") !== originalVersionFile) {
      fs.writeFileSync(versionFile, originalVersionFile);
    }
    if (fs.readFileSync(goVersionFile, "utf8") !== originalGoVersionFile) {
      fs.writeFileSync(goVersionFile, originalGoVersionFile);
    }
  }
});
{
  if (version !== COMPANION_VERSION) {
    step(`Setting COMPANION_VERSION to ${version}`);
    const next = originalVersionFile.replace(
      /export const COMPANION_VERSION = "[^"]*";/,
      `export const COMPANION_VERSION = "${version}";`,
    );
    if (next === originalVersionFile) die("couldn't find COMPANION_VERSION in version.mjs");
    fs.writeFileSync(versionFile, next);

    const nextGo = originalGoVersionFile.replace(
      /var Version = "[^"]*"/,
      `var Version = "${version}"`,
    );
    if (nextGo === originalGoVersionFile) die("couldn't find Version in companion/internal/version/version.go");
    fs.writeFileSync(goVersionFile, nextGo);
  }

  if (!skipTests) {
    step("Running tests");
    sh("npm", ["test", "--silent"], { show: true });
    sh("npm", ["run", "test:companion", "--silent"], { show: true });
  }

  step(`Building ${platforms.join(", ")}`);
  // a fresh process, so it reads the new version.mjs
  sh(process.execPath, [path.join(root, "scripts", "package-companion.mjs"), ...platforms], { show: true });
  const expectedFiles = platforms.flatMap((p) => PLATFORMS[p].files(version));
  const assets = expectedFiles
    .map((f) => path.join(root, "dist-companion", f))
    .filter((p) => fs.existsSync(p));
  if (!assets.length) die("build didn't produce any release assets in dist-companion/");

  if (dryRun) {
    console.log(`\nDry run: built ${assets.map((a) => path.basename(a)).join(", ")}.`);
    console.log(`Would commit, tag ${tag}, push, and publish "${title}"${draft ? " as a draft" : ""} with notes:\n`);
    console.log(body);
    process.exit(0);
  }

  step(`Committing and tagging ${tag}`);
  if (version !== COMPANION_VERSION) {
    sh("git", ["add", versionFile, goVersionFile]);
    sh("git", ["commit", "--quiet", "-m", `Release companion v${version}`]);
  }
  keepVersionFile = true;
  sh("git", ["tag", "-a", tag, "-m", `Companion v${version}`]);

  step("Pushing");
  sh("git", ["push", "--quiet", "origin", BRANCH, tag], { show: true });

  step("Publishing the GitHub release");
  const notesFile = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "scr-release-")), "notes.md");
  fs.writeFileSync(notesFile, body);
  const url = sh("gh", [
    "release",
    "create",
    tag,
    ...assets,
    "--verify-tag",
    "--title",
    title,
    "--notes-file",
    notesFile,
    ...(draft ? ["--draft"] : ["--latest"]),
  ]);
  console.log(`\nReleased ${title}: ${url}`);
}
