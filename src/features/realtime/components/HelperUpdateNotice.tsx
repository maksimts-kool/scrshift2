import { useState } from "react";
import { Alert, Button } from "@mui/material";
import { installHelperUpdate, shortVersion, type HelperInfo } from "../services/companion-api";

/** "Helper X is available" with an install button, once the helper found one. */
export function HelperUpdateNotice({ helper, onChange }: { helper: HelperInfo; onChange: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { update } = helper;
  if (!update.available) return null;
  const installing = busy || update.installing;
  const onInstall = () => {
    setBusy(true);
    setError(null);
    installHelperUpdate()
      .then(onChange)
      .catch((e: unknown) => {
        setError(String((e as Error)?.message ?? e));
        setBusy(false);
      });
  };
  return (
    <Alert
      severity="info"
      action={
        <Button color="inherit" size="small" disabled={installing} onClick={onInstall}>
          {installing ? "Installing…" : "Install and restart"}
        </Button>
      }
    >
      SCR Shift Helper {shortVersion(update.available)} is available (you have{" "}
      {shortVersion(update.current)}).
      {installing && " It reconnects by itself once it has restarted."}
      {error && ` Couldn't install: ${error}.`}
    </Alert>
  );
}
