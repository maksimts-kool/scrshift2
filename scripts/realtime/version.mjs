// The companion's own version: two parts, MAJOR.MINOR ("2.1"). Released with
// `npm run release`, which bumps it, builds, tags `companion-v<version>` and
// publishes the GitHub release. The update check compares this against the
// newest such tag, and the site warns about companions too old to report one.
export const COMPANION_VERSION = "2.2";

/** where the companion releases live (GitHub owner/repo) */
export const RELEASES_REPO = "maksimts-kool/scrshift2";
export const RELEASES_PAGE = `https://github.com/${RELEASES_REPO}/releases`;

/** the platforms the companion is built for, in the order release names list them */
export const PLATFORMS = {
  windows: { label: "Windows", ext: "zip" },
  linux: { label: "Linux", ext: "tar.gz" },
};

/** release asset name, e.g. SCR-Companion-v2.1-windows.zip */
export const archiveName = (platform, version = COMPANION_VERSION) =>
  `SCR-Companion-v${version}-${platform}.${PLATFORMS[platform].ext}`;
