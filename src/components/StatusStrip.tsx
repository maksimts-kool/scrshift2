import {
  Box,
  Button,
  Chip,
  CircularProgress,
  LinearProgress,
  Stack,
  Tooltip,
  Typography,
  alpha,
  useTheme,
} from "@mui/material";
import AccessTimeFilledRoundedIcon from "@mui/icons-material/AccessTimeFilledRounded";
import AltRouteRoundedIcon from "@mui/icons-material/AltRouteRounded";
import CheckCircleRoundedIcon from "@mui/icons-material/CheckCircleRounded";
import CloudOffRoundedIcon from "@mui/icons-material/CloudOffRounded";
import CodeRoundedIcon from "@mui/icons-material/CodeRounded";
import DownloadRoundedIcon from "@mui/icons-material/DownloadRounded";
import EmojiEventsRoundedIcon from "@mui/icons-material/EmojiEventsRounded";
import ErrorOutlineRoundedIcon from "@mui/icons-material/ErrorOutlineRounded";
import FolderOffRoundedIcon from "@mui/icons-material/FolderOffRounded";
import HourglassTopRoundedIcon from "@mui/icons-material/HourglassTopRounded";
import MyLocationRoundedIcon from "@mui/icons-material/MyLocationRounded";
import PlayArrowRoundedIcon from "@mui/icons-material/PlayArrowRounded";
import RefreshRoundedIcon from "@mui/icons-material/RefreshRounded";
import ScheduleRoundedIcon from "@mui/icons-material/ScheduleRounded";
import SensorsRoundedIcon from "@mui/icons-material/SensorsRounded";
import SystemUpdateAltRoundedIcon from "@mui/icons-material/SystemUpdateAltRounded";
import TaskAltRoundedIcon from "@mui/icons-material/TaskAltRounded";
import TrainRoundedIcon from "@mui/icons-material/TrainRounded";
import TuneRoundedIcon from "@mui/icons-material/TuneRounded";
import WrongLocationRoundedIcon from "@mui/icons-material/WrongLocationRounded";
import type { ReactNode } from "react";
import type { Shift } from "../types";
import type { Activity, LiveShift, RtStatus } from "../lib/realtime";
import { ukFormat } from "../lib/realtime";
import { fmtDuration, operatorAccent } from "../lib/format";
import { COMPANION_SOURCE_URL, type CompanionDownloads } from "../lib/companion";
import { OperatorIcon, PulsingDot, RouteArrow } from "./Icons";
import type { TrackingMode } from "./AppHeader";

type StatusTone = "default" | "info" | "success" | "warning" | "error";

interface StatusStripProps {
  tracking: TrackingMode;
  onTrackingChange: (mode: TrackingMode) => void;
  rtOffered: boolean;
  rtSt: RtStatus | null;
  rtError: string | null;
  onRetryRt: () => void;
  shift: Shift | null;
  selectedTrain: string | null;
  live: LiveShift | null;
  lastAct: Activity | null;
  nowUk: number;
  companionDownloads: CompanionDownloads;
  selectedLegIndex: number;
  onFocusLeg: (index: number) => void;
}

export function StatusStrip({
  tracking,
  onTrackingChange,
  rtOffered,
  rtSt,
  rtError,
  onRetryRt,
  shift,
  selectedTrain,
  live,
  lastAct,
  nowUk,
  companionDownloads,
  selectedLegIndex,
  onFocusLeg,
}: StatusStripProps) {
  const theme = useTheme();
  const isDark = theme.palette.mode === "dark";
  const realtime = tracking === "rt";

  let tone: StatusTone = "default";
  let badgeIcon: ReactNode = <TuneRoundedIcon sx={{ fontSize: 16 }} />;
  let badgeLabel = "Planner";
  let message: ReactNode = null;
  let actions: ReactNode = null;
  let pulsing = false;

  const doneCount = live ? live.legs.filter((l) => l.status === "done").length : 0;
  const totalLegs = shift?.legs.length ?? 0;
  const liveIdx = live ? live.legs.findIndex((l) => l.status === "live") : -1;

  if (!realtime) {
    tone = shift ? "info" : "default";
    badgeIcon = <TuneRoundedIcon sx={{ fontSize: 15 }} />;
    badgeLabel = "Planner";
    if (shift) {
      const accent = operatorAccent(shift.operator, isDark);
      const first = shift.legs[0];
      const last = shift.legs[shift.legs.length - 1];
      message = (
        <Stack direction="row" spacing={1} sx={{ alignItems: "center", flexWrap: "wrap", rowGap: 0.25 }}>
          <Stack direction="row" spacing={0.5} sx={{ alignItems: "center", color: accent, fontWeight: 700 }}>
            <OperatorIcon operator={shift.operator} sx={{ fontSize: 16 }} />
            <Typography variant="body2" sx={{ fontWeight: 700, color: "text.primary" }}>
              {shift.operator}
            </Typography>
          </Stack>
          <Stack direction="row" sx={{ alignItems: "center" }}>
            <Typography variant="body2" color="text.secondary">
              {first.from}
            </Typography>
            <RouteArrow />
            <Typography variant="body2" color="text.secondary">
              {last.to}
            </Typography>
          </Stack>
          <Chip
            size="small"
            variant="outlined"
            icon={<AltRouteRoundedIcon sx={{ fontSize: 14 }} />}
            label={`${shift.legs.length} legs`}
          />
          <Chip
            size="small"
            variant="outlined"
            icon={<ScheduleRoundedIcon sx={{ fontSize: 14 }} />}
            label={fmtDuration(shift.totalMin)}
          />
          {selectedTrain && (
            <Chip
              size="small"
              variant="outlined"
              icon={<TrainRoundedIcon sx={{ fontSize: 14 }} />}
              label={selectedTrain}
            />
          )}
        </Stack>
      );
    } else {
      message = (
        <Typography variant="body2" color="text.secondary">
          Ready — choose an operator and shift length on the left to generate a timetable.
        </Typography>
      );
    }
    actions = (
      <Button
        size="small"
        variant={rtOffered ? "contained" : "outlined"}
        color={rtOffered ? "success" : "inherit"}
        startIcon={<SensorsRoundedIcon sx={{ fontSize: 16 }} />}
        onClick={() => onTrackingChange("rt")}
        sx={{ py: 0.25, px: 1.25, fontSize: "0.75rem", whiteSpace: "nowrap" }}
      >
        {rtOffered ? "Companion ready · Go live" : "Switch to Real time"}
      </Button>
    );
  } else if (!rtOffered) {
    tone = "info";
    badgeIcon = <CloudOffRoundedIcon sx={{ fontSize: 15 }} />;
    badgeLabel = "Companion needed";
    message = (
      <Typography variant="body2" sx={{ lineHeight: 1.35 }}>
        Install SCR Companion ({companionDownloads.osLabel}) to track live driving from Roblox logs.{" "}
        <Typography component="span" variant="body2" color="text.secondary">
          {companionDownloads.instruction}
        </Typography>
      </Typography>
    );
    actions = (
      <Stack direction="row" spacing={0.75} sx={{ alignItems: "center", flexShrink: 0 }}>
        {companionDownloads.links.map((item) => (
          <Button
            key={item.label}
            size="small"
            variant="contained"
            color="primary"
            href={item.url}
            startIcon={<DownloadRoundedIcon sx={{ fontSize: 15 }} />}
            sx={{ py: 0.25, px: 1.2, fontSize: "0.75rem", whiteSpace: "nowrap" }}
          >
            {item.label}
          </Button>
        ))}
        <Tooltip title="Companion source code on GitHub">
          <Button
            size="small"
            variant="outlined"
            color="inherit"
            href={COMPANION_SOURCE_URL}
            target="_blank"
            rel="noreferrer"
            startIcon={<CodeRoundedIcon sx={{ fontSize: 15 }} />}
            sx={{ py: 0.25, px: 1, fontSize: "0.75rem", whiteSpace: "nowrap" }}
          >
            Source
          </Button>
        </Tooltip>
      </Stack>
    );
  } else if (rtError) {
    tone = "error";
    badgeIcon = <ErrorOutlineRoundedIcon sx={{ fontSize: 15 }} />;
    badgeLabel = "Connection error";
    message = <Typography variant="body2">Connection failed: {rtError}</Typography>;
    actions = (
      <Button
        size="small"
        variant="outlined"
        color="error"
        startIcon={<RefreshRoundedIcon sx={{ fontSize: 15 }} />}
        onClick={onRetryRt}
        sx={{ py: 0.25, px: 1.1, fontSize: "0.75rem" }}
      >
        Retry
      </Button>
    );
  } else if (!rtSt || rtSt.phase === "stopped") {
    tone = "info";
    badgeIcon = <CircularProgress size={13} color="inherit" />;
    badgeLabel = "Connecting";
    message = <Typography variant="body2">Connecting to the SCR Companion…</Typography>;
  } else if (rtSt.phase === "no-log") {
    tone = "warning";
    badgeIcon = <FolderOffRoundedIcon sx={{ fontSize: 15 }} />;
    badgeLabel = "No Roblox log";
    message = (
      <Typography variant="body2">
        No Roblox log found in {rtSt.logDirs.join(", ")}. Start Roblox or set <code>RT_LOG_DIR</code>.
      </Typography>
    );
  } else if (rtSt.phase === "error") {
    tone = "error";
    badgeIcon = <ErrorOutlineRoundedIcon sx={{ fontSize: 15 }} />;
    badgeLabel = "Log error";
    message = (
      <Typography variant="body2">
        Can&apos;t read the Roblox log: {rtSt.error ?? "unknown"}.
      </Typography>
    );
    actions = (
      <Button
        size="small"
        variant="outlined"
        color="error"
        startIcon={<RefreshRoundedIcon sx={{ fontSize: 15 }} />}
        onClick={onRetryRt}
        sx={{ py: 0.25, px: 1.1, fontSize: "0.75rem" }}
      >
        Retry
      </Button>
    );
  } else if (rtSt.phase === "waiting") {
    tone = "info";
    badgeIcon = <HourglassTopRoundedIcon sx={{ fontSize: 15 }} />;
    badgeLabel = "Waiting";
    const waitingText =
      rtSt.roblox === false || (rtSt.roblox == null && rtSt.stale)
        ? "Companion ready — start Roblox to begin live tracking."
        : rtSt.inScr
          ? "In SCR — waiting for train announcements (log idle)."
          : "Companion ready — join an SCR server to start tracking.";
    message = <Typography variant="body2">{waitingText}</Typography>;
  } else if (!shift || !live) {
    tone = "success";
    badgeIcon = <CheckCircleRoundedIcon sx={{ fontSize: 15 }} />;
    badgeLabel = "In SCR";
    message = (
      <Typography variant="body2">
        Connected and in SCR — generate a shift to track your legs live.
      </Typography>
    );
  } else if (live.offPlan) {
    tone = "warning";
    badgeIcon = <WrongLocationRoundedIcon sx={{ fontSize: 15 }} />;
    badgeLabel = "Off-plan";
    const s = live.offPlan;
    const idx = live.legs.findIndex((l) => l.status !== "done");
    const exp = idx >= 0 ? shift.legs[idx] : null;
    message = (
      <Stack direction="row" spacing={0.75} sx={{ alignItems: "center", flexWrap: "wrap" }}>
        <Typography variant="body2" sx={{ fontWeight: 600 }}>
          Driving {s.routeCode} {s.origin}
        </Typography>
        <RouteArrow />
        <Typography variant="body2" sx={{ fontWeight: 600 }}>
          {s.destination}
        </Typography>
        {exp && (
          <Stack direction="row" sx={{ alignItems: "center", color: "text.secondary" }}>
            <Typography variant="body2" color="text.secondary" sx={{ mr: 0.5 }}>
              (Expected Leg {idx + 1}: {exp.route.code} {exp.from}
            </Typography>
            <RouteArrow />
            <Typography variant="body2" color="text.secondary">
              {exp.to})
            </Typography>
          </Stack>
        )}
      </Stack>
    );
  } else if (liveIdx >= 0) {
    tone = "success";
    pulsing = true;
    badgeIcon = <SensorsRoundedIcon sx={{ fontSize: 15 }} />;
    badgeLabel = `Live · Leg ${liveIdx + 1}`;
    const s = live.legs[liveIdx].service;
    const leg = shift.legs[liveIdx];
    message = (
      <Stack direction="row" spacing={0.5} sx={{ alignItems: "center", flexWrap: "wrap" }}>
        <Typography variant="body2" sx={{ fontFamily: "monospace", fontWeight: 700 }}>
          {s?.headcode ? `${s.headcode} ` : ""}
          {s?.routeCode ?? leg.route.code}
        </Typography>
        <Typography variant="body2" sx={{ fontWeight: 600 }}>
          {s?.origin ?? leg.from}
        </Typography>
        <RouteArrow />
        <Typography variant="body2" sx={{ fontWeight: 600 }}>
          {s?.destination ?? leg.to}
        </Typography>
        {s?.status && (
          <Chip
            size="small"
            color="success"
            variant="outlined"
            label={s.status}
            sx={{ ml: 0.5, fontWeight: 600 }}
          />
        )}
      </Stack>
    );
    if (selectedLegIndex !== liveIdx) {
      actions = (
        <Button
          size="small"
          variant="contained"
          color="success"
          startIcon={<MyLocationRoundedIcon sx={{ fontSize: 15 }} />}
          onClick={() => onFocusLeg(liveIdx)}
          sx={{ py: 0.25, px: 1.1, fontSize: "0.75rem", whiteSpace: "nowrap" }}
        >
          Jump to live leg
        </Button>
      );
    }
  } else {
    const nextIdx = live.legs.findIndex((l) => l.status !== "done");
    if (nextIdx < 0) {
      tone = "success";
      badgeIcon = <EmojiEventsRoundedIcon sx={{ fontSize: 15 }} />;
      badgeLabel = "Complete";
      message = (
        <Typography variant="body2" sx={{ fontWeight: 600 }}>
          Shift complete! All {totalLegs} legs finished.
        </Typography>
      );
    } else {
      tone = "info";
      badgeIcon = <PlayArrowRoundedIcon sx={{ fontSize: 15 }} />;
      badgeLabel = `Next · Leg ${nextIdx + 1}`;
      const nextLeg = shift.legs[nextIdx];
      message = (
        <Stack direction="row" spacing={0.5} sx={{ alignItems: "center", flexWrap: "wrap" }}>
          <Typography variant="body2" sx={{ fontFamily: "monospace", fontWeight: 700 }}>
            {nextLeg.route.code}
          </Typography>
          <Typography variant="body2" sx={{ fontWeight: 600 }}>
            {nextLeg.from}
          </Typography>
          <RouteArrow />
          <Typography variant="body2" sx={{ fontWeight: 600 }}>
            {nextLeg.to}
          </Typography>
          {lastAct?.state === "offline" && (
            <Chip size="small" color="warning" variant="outlined" label="Not in SCR" sx={{ ml: 0.5 }} />
          )}
          <Typography variant="caption" color="text.secondary" sx={{ ml: 0.5 }}>
            Estimates active until departure
          </Typography>
        </Stack>
      );
    }
  }

  // Companion update pill (if running an older companion)
  let updateAction: ReactNode = null;
  if (realtime && rtOffered && rtSt) {
    if (!rtSt.version) {
      updateAction = (
        <Button
          size="small"
          variant="outlined"
          color="info"
          href={companionDownloads.primaryUrl}
          startIcon={<SystemUpdateAltRoundedIcon sx={{ fontSize: 15 }} />}
          sx={{ py: 0.25, px: 1, fontSize: "0.75rem", whiteSpace: "nowrap" }}
        >
          Update companion
        </Button>
      );
    } else if (rtSt.update?.available && rtSt.update.latest) {
      updateAction = (
        <Tooltip title={`Companion v${rtSt.update.latest} available (you have v${rtSt.version})`}>
          <Button
            size="small"
            variant="outlined"
            color="info"
            href={rtSt.update.url}
            target="_blank"
            rel="noopener"
            startIcon={<SystemUpdateAltRoundedIcon sx={{ fontSize: 15 }} />}
            sx={{ py: 0.25, px: 1, fontSize: "0.75rem", whiteSpace: "nowrap" }}
          >
            v{rtSt.update.latest}
          </Button>
        </Tooltip>
      );
    }
  }

  const tonePalette =
    tone === "success"
      ? theme.palette.success.main
      : tone === "warning"
        ? theme.palette.warning.main
        : tone === "error"
          ? theme.palette.error.main
          : tone === "info"
            ? theme.palette.info.main
            : theme.palette.text.secondary;

  const progressPct = totalLegs > 0 ? Math.round((doneCount / totalLegs) * 100) : 0;

  return (
    <Box
      role="status"
      aria-live="polite"
      sx={{
        bgcolor:
          tone === "default"
            ? alpha(theme.palette.background.paper, 0.94)
            : alpha(tonePalette, isDark ? 0.12 : 0.08),
        backdropFilter: "blur(10px)",
        borderBottom: "1px solid",
        borderColor: tone === "default" ? "divider" : alpha(tonePalette, 0.3),
        position: "relative",
      }}
    >
      <Box
        sx={{
          maxWidth: 1720,
          mx: "auto",
          px: { xs: 1.5, sm: 2.5 },
          py: 0.85,
          display: "flex",
          alignItems: "center",
          gap: 1.25,
          flexWrap: "wrap",
        }}
      >
        <Chip
          size="small"
          icon={
            pulsing ? (
              <Box sx={{ pl: 0.75, display: "flex", alignItems: "center" }}>
                <PulsingDot color={tonePalette} />
              </Box>
            ) : (
              <Box sx={{ pl: 0.5, display: "flex", alignItems: "center", color: "inherit" }}>
                {badgeIcon}
              </Box>
            )
          }
          label={badgeLabel}
          sx={{
            fontWeight: 700,
            bgcolor: alpha(tonePalette, isDark ? 0.22 : 0.14),
            color: tone === "default" ? "text.primary" : tonePalette,
            border: "1px solid",
            borderColor: alpha(tonePalette, 0.35),
            flexShrink: 0,
          }}
        />

        <Box sx={{ flex: "1 1 220px", minWidth: 0 }}>{message}</Box>

        <Stack direction="row" spacing={1} sx={{ alignItems: "center", flexWrap: "wrap" }}>
          {actions}
          {updateAction}
          {realtime && shift && live && (
            <Tooltip title={`${doneCount} of ${totalLegs} legs completed`}>
              <Chip
                size="small"
                variant="outlined"
                icon={<TaskAltRoundedIcon sx={{ fontSize: 15, color: "success.main" }} />}
                label={`${doneCount}/${totalLegs}`}
                sx={{ fontFamily: "monospace", fontWeight: 700 }}
              />
            </Tooltip>
          )}
          {realtime && (
            <Chip
              size="small"
              variant="outlined"
              icon={<AccessTimeFilledRoundedIcon sx={{ fontSize: 14 }} />}
              label={`${ukFormat(nowUk)} UK`}
              sx={{ fontFamily: "monospace", fontWeight: 600 }}
            />
          )}
        </Stack>
      </Box>

      {realtime && shift && live && (
        <LinearProgress
          variant="determinate"
          value={progressPct}
          color={doneCount === totalLegs ? "success" : "primary"}
          sx={{
            height: 2.5,
            bgcolor: alpha(tonePalette, 0.12),
          }}
        />
      )}
    </Box>
  );
}
