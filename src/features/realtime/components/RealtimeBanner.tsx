import { Alert, Button, CircularProgress } from "@mui/material";
import SensorsIcon from "@mui/icons-material/Sensors";
import type { Shift } from "../../../core/generator/types";
import type { Activity, LiveShift, RtStatus } from "../../../core/realtime/types";

/** What real-time mode is doing: connecting, waiting for SCR, live on a leg, off-plan… */
export function RealtimeBanner({
  st,
  error,
  shift,
  live,
  lastAct,
  onRetry,
  onOpenSettings,
}: {
  st: RtStatus | null;
  error: string | null;
  shift: Shift | null;
  live: LiveShift | null;
  lastAct: Activity | null;
  onRetry: () => void;
  onOpenSettings: () => void;
}) {
  const retry = (
    <Button color="inherit" size="small" onClick={onRetry}>
      Retry
    </Button>
  );
  if (error) {
    return (
      <Alert severity="error" action={retry}>
        Real time failed: {error}.
      </Alert>
    );
  }
  if (!st || st.phase === "stopped") {
    return (
      <Alert severity="info" icon={<CircularProgress size={18} />}>
        Looking for the Roblox log…
      </Alert>
    );
  }
  if (st.phase === "no-log") {
    return (
      <Alert
        severity="warning"
        action={
          <Button color="inherit" size="small" onClick={onOpenSettings}>
            Settings
          </Button>
        }
      >
        No Roblox log in {st.logDirs.join(", ")}. Start Roblox, or pick its log folder in
        Settings.
      </Alert>
    );
  }
  if (st.phase === "error") {
    return (
      <Alert severity="error" action={retry}>
        Can't read the Roblox log: {st.error ?? "unknown"}.
      </Alert>
    );
  }
  if (st.phase === "waiting") {
    return (
      <Alert severity="info">
        Watching the Roblox log —{" "}
        {st.roblox === false || (st.roblox == null && st.stale)
          ? "start Roblox"
          : st.inScr
            ? "in SCR, log idle"
            : "join SCR"}
        .
      </Alert>
    );
  }
  // ready
  if (!shift || !live) {
    return (
      <Alert severity="success">
        In SCR — generate a shift and drive it.
      </Alert>
    );
  }
  if (live.offPlan) {
    const s = live.offPlan;
    const idx = live.legs.findIndex((l) => l.status !== "done");
    const exp = idx >= 0 ? shift.legs[idx] : null;
    return (
      <Alert severity="warning">
        Off-plan: driving {s.routeCode} {s.origin} → {s.destination}
        {exp ? `; leg ${idx + 1} is ${exp.route.code} ${exp.from} → ${exp.to}` : ""}.
      </Alert>
    );
  }
  const liveIdx = live.legs.findIndex((l) => l.status === "live");
  if (liveIdx >= 0) {
    const s = live.legs[liveIdx].service;
    return (
      <Alert severity="success" icon={<SensorsIcon />}>
        Live on leg {liveIdx + 1}: {s?.routeCode} {s?.origin} → {s?.destination}
        {s?.status ? ` — ${s.status}` : ""}
      </Alert>
    );
  }
  const nextIdx = live.legs.findIndex((l) => l.status !== "done");
  if (nextIdx < 0) {
    return <Alert severity="success">Shift complete!</Alert>;
  }
  const nextLeg = shift.legs[nextIdx];
  const idleNote = lastAct?.state === "offline" ? " (not in SCR)" : "";
  return (
    <Alert severity="info">
      Next: leg {nextIdx + 1}, {nextLeg.route.code} {nextLeg.from} → {nextLeg.to}
      {idleNote}. Times are estimates until it starts.
    </Alert>
  );
}
