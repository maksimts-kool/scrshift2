// "Check for updates": asks GitHub for the newest published companion release
// (a tag `companion-v<semver>`, not a draft or pre-release) and compares it
// with this build's version. Only reads the public releases list; the update
// itself is a download the user starts from the release page.
import { RELEASES_PAGE, RELEASES_REPO } from "./version.mjs";

/** -1 / 0 / 1 for dotted numeric versions ("2.10.0" > "2.9.1") */
export function compareVersions(a, b) {
  const pa = String(a).split(".").map((n) => parseInt(n, 10) || 0);
  const pb = String(b).split(".").map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d) return d < 0 ? -1 : 1;
  }
  return 0;
}

const TAG_RE = /^companion-v(\d+(?:\.\d+)*)$/;

/** the newest companion release in a GitHub /releases response, or null */
export function newestCompanionRelease(releases) {
  let best = null;
  for (const r of releases ?? []) {
    const m = TAG_RE.exec(r?.tag_name ?? "");
    if (!m || r.draft || r.prerelease) continue;
    if (!best || compareVersions(m[1], best.version) > 0) {
      best = { version: m[1], url: r.html_url ?? `${RELEASES_PAGE}/tag/${r.tag_name}` };
    }
  }
  return best;
}

/**
 * Keeps the last update-check result; `check()` refreshes it. The state is
 * what /api/rt/status reports as `update`:
 *   { current, latest, available, url, checkedAt, checking, error }
 */
export function createUpdateChecker({
  current,
  repo = RELEASES_REPO,
  fetchImpl = globalThis.fetch,
  log = () => {},
} = {}) {
  const state = {
    current,
    latest: null,
    available: false,
    url: RELEASES_PAGE,
    checkedAt: null,
    checking: false,
    error: null,
  };
  let inflight = null;

  async function run() {
    state.checking = true;
    try {
      const res = await fetchImpl(`https://api.github.com/repos/${repo}/releases?per_page=30`, {
        headers: {
          Accept: "application/vnd.github+json",
          "User-Agent": `scr-companion/${current}`,
        },
        signal: AbortSignal.timeout(10_000),
      });
      if (!res.ok) throw new Error(`GitHub answered ${res.status}`);
      const newest = newestCompanionRelease(await res.json());
      state.latest = newest?.version ?? null;
      state.available = !!newest && compareVersions(newest.version, current) > 0;
      state.url = newest?.url ?? RELEASES_PAGE;
      state.error = null;
      log(
        state.available
          ? `Update available: v${state.latest} (this is v${current}) - ${state.url}`
          : `Up to date (v${current}${state.latest ? `, newest release v${state.latest}` : ""})`,
      );
    } catch (e) {
      state.error = e?.name === "TimeoutError" ? "GitHub didn't answer" : (e?.message ?? String(e));
      log(`Update check failed: ${state.error}`);
    } finally {
      state.checking = false;
      state.checkedAt = new Date().toISOString();
    }
  }

  return {
    /** runs a check (joining one already under way) and returns the result */
    async check() {
      inflight ??= run().finally(() => {
        inflight = null;
      });
      await inflight;
      return { ...state };
    },
    get() {
      return { ...state };
    },
  };
}
