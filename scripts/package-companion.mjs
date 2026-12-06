// Builds the native Go companion executables and OS packages:
//
//   npm run package:companion                      the OS it runs on
//   npm run package:companion -- windows linux     those platforms
//
//   linux   -> dist-companion/SCR-Companion-v<version>-linux-x86_64.rpm
//              dist-companion/SCR-Companion-v<version>-linux-amd64.deb
//              (zero-dependency static Go binary + .desktop launcher + icons,
//              packaged with nFPM)
//   windows -> dist-companion/SCR-Companion-v<version>-windows.exe
//              (standalone silent GUI executable, cross-compilable from Linux!)
//              + dist-companion/SCR-Companion-v<version>-windows-setup.exe
//              (Inno Setup installer when ISCC is available, e.g. on Windows/CI)
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { PLATFORMS, readCompanionVersion } from "./companion-meta.mjs";

const COMPANION_VERSION = readCompanionVersion();

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const companionDir = path.join(root, "companion");
const buildDir = path.join(companionDir, "build");
const outDir = path.join(root, "dist-companion");
const verPkg = "github.com/maksimts-kool/scrshift2/companion/internal/version.Version";

const mb = (p) => (fs.statSync(p).size / 1024 / 1024).toFixed(1);
const fail = (msg) => {
  console.error(msg);
  process.exit(1);
};

function run(cmd, args, { cwd = companionDir, env = process.env, ok = false } = {}) {
  const res = spawnSync(cmd, args, { cwd, env, stdio: "inherit" });
  if (res.error) {
    if (ok) return false;
    fail(`couldn't run ${cmd}: ${res.error.message}`);
  }
  if (res.status !== 0) {
    if (ok) return false;
    fail(`${cmd} ${args.join(" ")} failed (exit ${res.status})`);
  }
  return true;
}

function hasTool(name) {
  const res = spawnSync(process.platform === "win32" ? "where" : "which", [name], { stdio: "ignore" });
  return res.status === 0;
}

const hostPlatform = { win32: "windows", linux: "linux" }[process.platform];
const wanted = process.argv.slice(2).map((a) => a.toLowerCase());
const platforms = wanted.length ? wanted : hostPlatform ? [hostPlatform] : [];
if (!platforms.length) {
  fail(`no package target for ${process.platform} — pass a platform: ${Object.keys(PLATFORMS).join(", ")}`);
}
for (const p of platforms) {
  if (!PLATFORMS[p]) fail(`unknown platform "${p}" — use ${Object.keys(PLATFORMS).join(", ")}`);
}

if (!hasTool("go")) {
  fail("Go is required to build the native companion (https://go.dev/dl/ or `sudo dnf install golang`).");
}

fs.mkdirSync(buildDir, { recursive: true });
fs.rmSync(outDir, { recursive: true, force: true });
fs.mkdirSync(outDir, { recursive: true });

// Generate PNG & ICO icon assets from the shared Go renderer (runs on host OS)
run("go", ["run", "./cmd/gen-icons", "./packaging/icons"]);

const built = [];

if (platforms.includes("linux")) {
  const binPath = path.join(buildDir, "scr-companion-linux-amd64");
  run(
    "go",
    [
      "build",
      "-trimpath",
      `-ldflags=-s -w -X ${verPkg}=${COMPANION_VERSION}`,
      "-o",
      binPath,
      "./cmd/scr-companion",
    ],
    {
      env: { ...process.env, CGO_ENABLED: "0", GOOS: "linux", GOARCH: "amd64" },
    },
  );

  if (hasTool("nfpm")) {
    const rpm = path.join(outDir, `SCR-Companion-v${COMPANION_VERSION}-linux-x86_64.rpm`);
    const deb = path.join(outDir, `SCR-Companion-v${COMPANION_VERSION}-linux-amd64.deb`);
    const nfpmEnv = { ...process.env, COMPANION_VERSION };
    run("nfpm", ["package", "--config", "packaging/nfpm.yaml", "--packager", "rpm", "--target", rpm], {
      env: nfpmEnv,
    });
    run("nfpm", ["package", "--config", "packaging/nfpm.yaml", "--packager", "deb", "--target", deb], {
      env: nfpmEnv,
    });
    built.push(rpm, deb);
  } else {
    const fallback = path.join(outDir, `scr-companion-v${COMPANION_VERSION}-linux-amd64`);
    fs.copyFileSync(binPath, fallback);
    fs.chmodSync(fallback, 0o755);
    built.push(fallback);
    console.warn("note: `nfpm` not found — built raw Linux binary only (install nfpm for .rpm and .deb)");
  }
}

if (platforms.includes("windows")) {
  const sysoPrefix = path.join(companionDir, "cmd", "scr-companion", "rsrc");
  const sysoFile = `${sysoPrefix}_windows_amd64.syso`;
  const winVer = `${COMPANION_VERSION}.0.0`;

  if (hasTool("go-winres")) {
    run("go-winres", [
      "make",
      "--in",
      "packaging/winres/winres.json",
      "--out",
      "cmd/scr-companion/rsrc",
      "--arch",
      "amd64",
      "--product-version",
      winVer,
      "--file-version",
      winVer,
    ]);
  } else {
    console.warn("note: `go-winres` not found — Windows .exe will be built without embedded Explorer icon");
  }

  const binPath = path.join(buildDir, "scr-companion-windows-amd64.exe");
  try {
    run(
      "go",
      [
        "build",
        "-trimpath",
        `-ldflags=-s -w -H=windowsgui -X ${verPkg}=${COMPANION_VERSION}`,
        "-o",
        binPath,
        "./cmd/scr-companion",
      ],
      {
        env: { ...process.env, CGO_ENABLED: "0", GOOS: "windows", GOARCH: "amd64" },
      },
    );
  } finally {
    fs.rmSync(sysoFile, { force: true });
  }

  const portable = path.join(outDir, `SCR-Companion-v${COMPANION_VERSION}-windows.exe`);
  fs.copyFileSync(binPath, portable);
  built.push(portable);

  // Build Inno Setup installer when ISCC is available (Windows / CI)
  const isccCandidates =
    process.platform === "win32"
      ? ["ISCC.exe", "C:\\Program Files (x86)\\Inno Setup 6\\ISCC.exe", "C:\\Program Files\\Inno Setup 6\\ISCC.exe"]
      : ["iscc"];
  const iscc = isccCandidates.find((c) => (path.isAbsolute(c) ? fs.existsSync(c) : hasTool(c)));
  if (iscc) {
    run(iscc, [
      `/DAppVersion=${COMPANION_VERSION}`,
      `/DBinaryPath=${binPath}`,
      `/DOutputDir=${outDir}`,
      path.join(companionDir, "packaging", "windows.iss"),
    ]);
    built.push(path.join(outDir, `SCR-Companion-v${COMPANION_VERSION}-windows-setup.exe`));
  }
}

for (const file of built) {
  console.log(`built ${path.relative(root, file)} (${mb(file)} MB), companion v${COMPANION_VERSION}`);
}
