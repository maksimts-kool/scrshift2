// The companion's own version: two parts, MAJOR.MINOR ("3.0"). Released with
// `npm run release`, which bumps it, builds native executables/packages, tags
// `companion-v<version>` and publishes the GitHub release. The update check
// compares this against the newest such tag, and the site warns about
// companions too old to report one.
export const COMPANION_VERSION = "3.0";

/** where the companion releases live (GitHub owner/repo) */
export const RELEASES_REPO = "maksimts-kool/scrshift2";
export const RELEASES_PAGE = `https://github.com/${RELEASES_REPO}/releases`;

/** the platforms the companion is built for, in the order release names list them */
export const PLATFORMS = {
  windows: { label: "Windows", files: (v) => [`SCR-Companion-v${v}-windows-setup.exe`, `SCR-Companion-v${v}-windows.exe`] },
  linux: { label: "Linux", files: (v) => [`SCR-Companion-v${v}-linux-x86_64.rpm`, `SCR-Companion-v${v}-linux-amd64.deb`] },
};

/** primary release asset name for a platform */
export const archiveName = (platform, version = COMPANION_VERSION) =>
  PLATFORMS[platform].files(version)[0];
