import { Alert, Button, LinearProgress } from "@mui/material";
import type { UpdaterState } from "../hooks/useUpdater";
import { shortVersion } from "../services/settings";

/** "Version X is available" with an install button, once a check found one. */
export function UpdateNotice({ updater, current }: { updater: UpdaterState; current: string | null }) {
  const { update, installing, progress } = updater;
  if (!update) return null;
  return (
    <Alert
      severity="info"
      action={
        <Button color="inherit" size="small" disabled={installing} onClick={() => void updater.install()}>
          {installing ? "Installing…" : "Install and restart"}
        </Button>
      }
    >
      Version {shortVersion(update.version)} is available
      {current ? ` (you have ${shortVersion(current)})` : ""}.
      {installing && (
        <LinearProgress
          variant={progress == null ? "indeterminate" : "determinate"}
          value={(progress ?? 0) * 100}
          sx={{ mt: 1 }}
        />
      )}
    </Alert>
  );
}
