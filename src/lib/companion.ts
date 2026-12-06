import { useEffect, useState } from "react";

/**
 * Companion downloads (native .exe / .rpm / .deb, falling back to older
 * portable archives). Looked up on GitHub Releases for the visitor's OS;
 * defaults to the releases page until resolved.
 */
export const COMPANION_REPO = "maksimts-kool/scrshift2";
export const COMPANION_RELEASES_URL = `https://github.com/${COMPANION_REPO}/releases`;
export const COMPANION_SOURCE_URL = `https://github.com/${COMPANION_REPO}`;

const isLinux =
  typeof navigator !== "undefined" &&
  /linux/i.test(navigator.userAgent) &&
  !/android/i.test(navigator.userAgent);

export interface CompanionDownloadLink {
  label: string;
  url: string;
}

export interface CompanionDownloads {
  osLabel: string;
  instruction: string;
  primaryUrl: string;
  links: CompanionDownloadLink[];
}

interface GhRelease {
  tag_name: string;
  draft: boolean;
  prerelease: boolean;
  assets: { name: string; browser_download_url: string }[];
}

let companionLookup: Promise<CompanionDownloadLink[] | null> | null = null;

/** newest companion installer/package links for this OS, or null if GitHub can't say */
function findCompanionDownloads(): Promise<CompanionDownloadLink[] | null> {
  companionLookup ??= fetch(`https://api.github.com/repos/${COMPANION_REPO}/releases?per_page=30`, {
    headers: { Accept: "application/vnd.github+json" },
  })
    .then((res) => (res.ok ? (res.json() as Promise<GhRelease[]>) : []))
    .then((releases) => {
      const parts = (tag: string) => tag.replace(/^companion-v/, "").split(".").map(Number);
      const newer = (a: GhRelease, b: GhRelease) => {
        const pa = parts(a.tag_name);
        const pb = parts(b.tag_name);
        for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
          const d = (pb[i] ?? 0) - (pa[i] ?? 0);
          if (d) return d;
        }
        return 0;
      };
      for (const r of releases
        .filter((r) => /^companion-v[\d.]+$/.test(r.tag_name) && !r.draft && !r.prerelease)
        .sort(newer)) {
        if (isLinux) {
          const rpm = r.assets.find((x) => /^SCR-Companion(-v[\d.]+)?-linux.*\.rpm$/i.test(x.name));
          const deb = r.assets.find((x) => /^SCR-Companion(-v[\d.]+)?-linux.*\.deb$/i.test(x.name));
          if (rpm || deb) {
            const links: CompanionDownloadLink[] = [];
            if (rpm) links.push({ label: ".rpm", url: rpm.browser_download_url });
            if (deb) links.push({ label: ".deb", url: deb.browser_download_url });
            return links;
          }
          const legacy = r.assets.find((x) => /^SCR-Companion(-v[\d.]+)?-linux\.tar\.gz$/i.test(x.name));
          if (legacy) return [{ label: "Download", url: legacy.browser_download_url }];
        } else {
          const setup = r.assets.find((x) => /^SCR-Companion(-v[\d.]+)?-windows-setup\.exe$/i.test(x.name));
          if (setup) return [{ label: "Download .exe", url: setup.browser_download_url }];
          const portable = r.assets.find((x) => /^SCR-Companion(-v[\d.]+)?-windows\.exe$/i.test(x.name));
          if (portable) return [{ label: "Download .exe", url: portable.browser_download_url }];
          const legacy = r.assets.find((x) => /^SCR-Companion(-v[\d.]+-windows)?\.zip$/i.test(x.name));
          if (legacy) return [{ label: "Download", url: legacy.browser_download_url }];
        }
      }
      return null;
    })
    .catch(() => null);
  return companionLookup;
}

/** resolved download links for the visitor's OS */
export function useCompanionDownloads(): CompanionDownloads {
  const [links, setLinks] = useState<CompanionDownloadLink[]>([
    { label: "Download", url: COMPANION_RELEASES_URL },
  ]);
  useEffect(() => {
    let alive = true;
    void findCompanionDownloads().then((found) => {
      if (alive && found?.length) setLinks(found);
    });
    return () => {
      alive = false;
    };
  }, []);
  return isLinux
    ? {
        osLabel: "Linux, for Sober",
        instruction: "Install and open SCR Companion — this page connects automatically.",
        primaryUrl: links[0]?.url ?? COMPANION_RELEASES_URL,
        links,
      }
    : {
        osLabel: "Windows",
        instruction: "Download and run SCR Companion — this page connects automatically.",
        primaryUrl: links[0]?.url ?? COMPANION_RELEASES_URL,
        links,
      };
}
