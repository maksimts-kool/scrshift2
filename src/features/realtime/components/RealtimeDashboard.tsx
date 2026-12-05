import { Alert, Stack } from "@mui/material";
import type { Shift } from "../../../core/generator/types";
import { ExternalLink } from "../../../components/ui";
import type { RealtimeState } from "../hooks/useRealtime";
import { ConnectionStatus } from "./ConnectionStatus";
import { RealtimeBanner } from "./RealtimeBanner";

export const RELEASES_URL = "https://github.com/maksimts-kool/scrshift2/releases/latest";

/** Real-time mode's status area: what the log says, and the watcher behind it. */
export function RealtimeDashboard({
  rt,
  shift,
  onOpenSettings,
}: {
  rt: RealtimeState;
  shift: Shift | null;
  onOpenSettings: () => void;
}) {
  if (!rt.available) {
    return (
      <Alert severity="info">
        Real time follows your driving from the Roblox log on your PC, which only the desktop
        app can read. Get the <ExternalLink href={RELEASES_URL}>SCR Shift Generator app</ExternalLink>{" "}
        for Windows, Linux or macOS and play SCR on the same PC.
      </Alert>
    );
  }
  return (
    <Stack spacing={1}>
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
