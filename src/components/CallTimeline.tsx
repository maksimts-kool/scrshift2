import { useEffect, useRef, useState } from "react";
import { Box, Chip, Stack, Typography, alpha, useTheme } from "@mui/material";
import CheckCircleRoundedIcon from "@mui/icons-material/CheckCircleRounded";
import ScheduleRoundedIcon from "@mui/icons-material/ScheduleRounded";
import SensorsRoundedIcon from "@mui/icons-material/SensorsRounded";
import SignpostRoundedIcon from "@mui/icons-material/SignpostRounded";
import SupportAgentRoundedIcon from "@mui/icons-material/SupportAgentRounded";
import TrainRoundedIcon from "@mui/icons-material/TrainRounded";
import WarningAmberRoundedIcon from "@mui/icons-material/WarningAmberRounded";
import { clockDelta, ukNowExact } from "../lib/realtime";
import type { StopDetail, StopRow } from "../lib/legView";

/**
 * How far the train has got from stop `from` to the next one, 0–1: time since
 * it actually left over the timetabled run between the two stops.
 */
function runProgress(from: StopRow, to: StopRow, now: number): number {
  if (from.departedMin == null) return 0.5;
  const run =
    from.schedMin != null && to.schedMin != null
      ? Math.max(1, clockDelta(from.schedMin, to.schedMin))
      : 2;
  return Math.min(1, Math.max(0, clockDelta(from.departedMin, now) / run));
}

const STOP_Y = 18;
const RAIL_W = 28;
const LINE_W = 4;
const DOT = 14;
const TRAIN_DOT = 28;

const onStop = (size: number) => ({
  position: "absolute",
  left: (RAIL_W - size) / 2,
  top: STOP_Y - size / 2,
  width: size,
  height: size,
  borderRadius: "50%",
  boxSizing: "border-box",
});

function TrainMarker({ accent, top }: { accent: string; top?: string }) {
  return (
    <Box
      sx={{
        ...onStop(TRAIN_DOT),
        ...(top && { top, transition: "top 1s linear" }),
        bgcolor: accent,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        boxShadow: `0 0 0 4px ${alpha(accent, 0.25)}`,
        zIndex: 2,
      }}
    >
      <TrainRoundedIcon sx={{ fontSize: 17, color: "#fff" }} />
    </Box>
  );
}

function StopMarker({ row, accent, train }: { row: StopRow; accent: string; train: boolean }) {
  if (row.state === "current" && train) return <TrainMarker accent={accent} />;
  const filled = row.state === "passed" || row.isEnd;
  return (
    <Box
      sx={{
        ...onStop(DOT),
        border: `3.5px solid ${accent}`,
        bgcolor: filled ? accent : "background.paper",
      }}
    />
  );
}

function DetailBadge({ detail }: { detail: StopDetail }) {
  const icon =
    detail.kind === "platform" ? (
      <SignpostRoundedIcon sx={{ fontSize: 13 }} />
    ) : detail.kind === "dispatcher" ? (
      <SupportAgentRoundedIcon sx={{ fontSize: 13 }} />
    ) : detail.kind === "delay" ? (
      <WarningAmberRoundedIcon sx={{ fontSize: 13 }} />
    ) : (
      <ScheduleRoundedIcon sx={{ fontSize: 13 }} />
    );

  return (
    <Chip
      size="small"
      variant="outlined"
      color={detail.kind === "delay" ? "warning" : "default"}
      icon={icon}
      label={detail.text}
      sx={{
        height: 21,
        fontSize: "0.72rem",
        "& .MuiChip-label": { px: 0.7 },
        "& .MuiChip-icon": { ml: 0.5, mr: -0.25 },
      }}
    />
  );
}

/**
 * Calling points on a vertical line. The stretch the train has covered is
 * drawn solid in the operator colour, the rest faded.
 */
export function CallTimeline({
  rows,
  accent,
  train = false,
  wide = false,
}: {
  rows: StopRow[];
  accent: string;
  /** the leg is live: draw the train */
  train?: boolean;
  /** full-width layout used in the main live view */
  wide?: boolean;
}) {
  const theme = useTheme();
  const isDark = theme.palette.mode === "dark";
  const covered = (r: StopRow) => r.state !== "future";
  let between = -1;
  if (train && !rows.some((r) => r.state === "current")) {
    const last = rows.findLastIndex((r) => r.state === "passed");
    if (last >= 0 && last < rows.length - 1) between = last;
  }

  const [now, setNow] = useState(ukNowExact);
  useEffect(() => {
    if (between < 0) return;
    setNow(ukNowExact());
    const iv = setInterval(() => setNow(ukNowExact()), 1000);
    return () => clearInterval(iv);
  }, [between]);

  const activeStopIdx = train
    ? (() => {
        const cur = rows.findIndex((r) => r.state === "current");
        return cur >= 0 ? cur : between;
      })()
    : -1;
  const activeStopRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (activeStopIdx >= 0) {
      activeStopRef.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
    }
  }, [activeStopIdx]);

  const progress = between >= 0 ? runProgress(rows[between], rows[between + 1], now) : 0;
  const travel = (TRAIN_DOT + DOT) / 2;
  const segment = (on: boolean) => ({
    position: "absolute",
    left: (RAIL_W - LINE_W) / 2,
    width: LINE_W,
    bgcolor: on ? accent : alpha(accent, 0.28),
  });

  return (
    <Box>
      {rows.map((r, i) => {
        const isCurrent = r.state === "current";
        const isOrigin = i === 0;
        const isTerminus = i === rows.length - 1;
        return (
          <Box
            key={`${r.station}-${i}`}
            ref={i === activeStopIdx ? activeStopRef : undefined}
            sx={{
              display: "flex",
              gap: 1.25,
              px: wide ? 1.25 : 0.5,
              borderRadius: wide ? 2 : 1,
              bgcolor: isCurrent
                ? alpha(theme.palette.success.main, isDark ? 0.14 : 0.08)
                : i % 2 === 1 && wide
                  ? alpha(theme.palette.action.hover, 0.03)
                  : "transparent",
            }}
          >
            <Typography
              variant="body2"
              sx={{
                fontFamily: "monospace",
                width: 48,
                flexShrink: 0,
                pt: "8px",
                fontSize: wide ? "0.86rem" : "0.82rem",
                color: r.timeColor,
                fontWeight: r.timeBold ? 700 : 500,
              }}
            >
              {r.time}
            </Typography>
            <Box sx={{ position: "relative", width: RAIL_W, flexShrink: 0 }}>
              {i > 0 && <Box sx={{ ...segment(covered(r)), top: 0, height: STOP_Y }} />}
              {i < rows.length - 1 && i !== between && (
                <Box sx={{ ...segment(covered(rows[i + 1])), top: STOP_Y, bottom: 0 }} />
              )}
              {i === between && (
                <>
                  <Box
                    sx={{
                      ...segment(true),
                      top: STOP_Y,
                      height: `calc(${progress} * (100% - ${2 * travel}px) + ${travel}px)`,
                      transition: "height 1s linear",
                    }}
                  />
                  <Box
                    sx={{
                      ...segment(false),
                      top: `calc(${progress} * (100% - ${2 * travel}px) + ${STOP_Y + travel}px)`,
                      bottom: 0,
                      transition: "top 1s linear",
                    }}
                  />
                  <TrainMarker
                    accent={accent}
                    top={`calc(${progress} * (100% - ${2 * travel}px) + ${STOP_Y + travel - TRAIN_DOT / 2}px)`}
                  />
                </>
              )}
              <StopMarker row={r} accent={accent} train={train} />
            </Box>

            <Box
              sx={{
                minWidth: 0,
                flexGrow: 1,
                pt: "7px",
                pb: i === between ? 8.5 : 1.15,
                borderBottom: wide && !isTerminus ? "1px solid" : "none",
                borderColor: "divider",
              }}
            >
              <Stack
                direction="row"
                spacing={1}
                sx={{
                  alignItems: "center",
                  justifyContent: "space-between",
                  flexWrap: "wrap",
                  rowGap: 0.5,
                }}
              >
                <Stack direction="row" spacing={0.75} sx={{ alignItems: "center", minWidth: 0 }}>
                  <Typography
                    variant="body2"
                    sx={{
                      fontSize: wide ? "0.92rem" : "0.86rem",
                      fontWeight: r.isEnd || isCurrent ? 700 : 500,
                      color: isCurrent ? "text.primary" : undefined,
                    }}
                  >
                    {r.station}
                  </Typography>
                  {wide && (isOrigin || isTerminus) && (
                    <Chip
                      size="small"
                      variant="outlined"
                      label={isOrigin ? "Origin" : "Terminus"}
                      sx={{
                        height: 19,
                        fontSize: "0.66rem",
                        color: "text.secondary",
                        "& .MuiChip-label": { px: 0.6 },
                      }}
                    />
                  )}
                </Stack>

                <Stack direction="row" spacing={0.5} sx={{ alignItems: "center", flexWrap: "wrap", rowGap: 0.4 }}>
                  {r.details.map((d, di) => (
                    <DetailBadge key={`${d.kind}-${di}`} detail={d} />
                  ))}
                  {wide && isCurrent && train && (
                    <Chip
                      size="small"
                      color="success"
                      icon={<SensorsRoundedIcon sx={{ fontSize: 13 }} />}
                      label="Current"
                      sx={{ height: 21, fontSize: "0.7rem", fontWeight: 700 }}
                    />
                  )}
                  {wide && r.state === "passed" && (
                    <Chip
                      size="small"
                      color="info"
                      variant="outlined"
                      icon={<CheckCircleRoundedIcon sx={{ fontSize: 13 }} />}
                      label="Passed"
                      sx={{ height: 21, fontSize: "0.7rem" }}
                    />
                  )}
                </Stack>
              </Stack>

              {r.notes.map((n) => (
                <Stack
                  key={n}
                  direction="row"
                  spacing={0.5}
                  sx={{ alignItems: "center", mt: 0.35, color: "warning.main" }}
                >
                  <WarningAmberRoundedIcon sx={{ fontSize: 13 }} />
                  <Typography variant="caption" color="warning.main">
                    {n}
                  </Typography>
                </Stack>
              ))}
            </Box>
          </Box>
        );
      })}
    </Box>
  );
}
