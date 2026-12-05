import type { MouseEvent, ReactNode } from "react";
import { Link } from "@mui/material";
import { isTauri } from "@tauri-apps/api/core";
import { openUrl } from "@tauri-apps/plugin-opener";

/**
 * A link to a web page. In the desktop app it opens in the system browser
 * (the app window itself only ever shows the app); in a browser, a new tab.
 */
export function ExternalLink({ href, children }: { href: string; children: ReactNode }) {
  const onClick = (e: MouseEvent) => {
    if (!isTauri()) return;
    e.preventDefault();
    void openUrl(href);
  };
  return (
    <Link href={href} target="_blank" rel="noreferrer" onClick={onClick}>
      {children}
    </Link>
  );
}
