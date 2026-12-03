// The companion's own version. Bump it for every companion release and tag
// the GitHub release `companion-v<version>`: the update check compares this
// against the newest such tag, and the site warns about companions too old to
// report one.
export const COMPANION_VERSION = "2.0.1";

/** where the companion releases live (GitHub owner/repo) */
export const RELEASES_REPO = "maksimts-kool/scrshift2";
export const RELEASES_PAGE = `https://github.com/${RELEASES_REPO}/releases`;
