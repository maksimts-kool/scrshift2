import { Alert, Button, CircularProgress, Stack } from "@mui/material";
import type { Shift } from "../../../core/generator/types";
import { ExternalLink } from "../../../components/ui";
import type { RealtimeState } from "../hooks/useRealtime";
import { HELPER_API_VERSION, HELPER_DOWNLOAD_URL, shortVersion } from "../services/companion-api";
import { ConnectionStatus } from "./ConnectionStatus";
import { HelperUpdateNotice } from "./HelperUpdateNotice";
import { RealtimeBanner } from "./RealtimeBanner";

/** Real time can't start yet: no helper, not paired, or the wrong version. */
function HelperNeeded({ rt }: { rt: RealtimeState }) {
  switch (rt.connection) {
    case "checking":
      return (
        <Alert severity="info" icon={<CircularProgress size={18} />}>
          Looking for the SCR Shift Helper on this PC…
        </Alert>
      );
    case "offline":
      return (
        <Alert severity="info">
          Real time follows your driving from the Roblox log on your PC, which a website can't read
          by itself. Install and start the{" "}
          <ExternalLink href={HELPER_DOWNLOAD_URL}>SCR Shift Helper</ExternalLink> (Windows, Linux
          or macOS) on the PC you play on; this page connects as soon as it runs. If your browser
          asks to let this site reach apps on your device, allow it.
        </Alert>
      );
    case "unpaired":
      return (
        <Alert severity="warning">
          The SCR Shift Helper{rt.health ? ` ${shortVersion(rt.health.version)}` : ""} is running,
          but this site isn't connected to it yet. Click its tray icon and pick{" "}
          <b>Connect website to this helper</b>.
        </Alert>
      );
    case "outdated":
      return (
        <Alert severity="warning">
          Your SCR Shift Helper{rt.health ? ` ${shortVersion(rt.health.version)}` : ""} doesn't
          match this site (API {rt.health?.api ?? "?"}, the site needs {HELPER_API_VERSION}). Update
          it from its tray menu, or get the{" "}
          <ExternalLink href={HELPER_DOWNLOAD_URL}>latest helper</ExternalLink>.
        </Alert>
      );
    default:
      return null;
  }
}

/** Real-time mode's status area: the helper link, what the log says, and the watcher behind it. */
export function RealtimeDashboard({
  rt,
  shift,
  onOpenSettings,
}: {
  rt: RealtimeState;
  shift: Shift | null;
  onOpenSettings: () => void;
}) {
  if (rt.connection !== "connected") {
    return (
      <Stack spacing={1}>
        <HelperNeeded rt={rt} />
        {rt.error && (
          <Alert
            severity="error"
            action={
              <Button color="inherit" size="small" onClick={rt.retry}>
                Retry
              </Button>
            }
          >
            Real time failed: {rt.error}.
          </Alert>
        )}
      </Stack>
    );
  }
  return (
    <Stack spacing={1}>
      {rt.helper && <HelperUpdateNotice helper={rt.helper} onChange={rt.refreshHelper} />}
      <RealtimeBanner
        st={rt.status}
        error={rt.error}
        shift={shift}
        live={rt.live}
        lastAct={rt.lastAct}
        onRetry={rt.retry}
        onOpenSettings={onOpenSettings}
      />
      {rt.status && rt.status.phase !== "stopped" && <ConnectionStatus st={rt.status} />}
    </Stack>
  );
}
