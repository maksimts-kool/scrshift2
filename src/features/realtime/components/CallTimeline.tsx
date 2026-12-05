import { useEffect, useState } from "react";
import { Box, Typography, alpha } from "@mui/material";
import TrainIcon from "@mui/icons-material/Train";
import { clockDelta, ukNowExact } from "../../../core/realtime/clock";
import type { StopRow } from "../format";

/**
 * How far the train has got from stop `from` to the next one, 0–1: time since
 * it actually left over the timetabled run between the two stops. A late
 * departure doesn't make it jump ahead, and an overrun waits just short of the
 * stop until the "Approaching" announcement moves it there.
 */
function runProgress(from: StopRow, to: StopRow, now: number): number {
  if (from.departedMin == null) return 0.5;
  const run =
    from.schedMin != null && to.schedMin != null
      ? Math.max(1, clockDelta(from.schedMin, to.schedMin))
      : 2;
  return Math.min(1, Math.max(0, clockDelta(from.departedMin, now) / run));
}

/** px from a row's top to the centre of its first text line (and its marker) */
const STOP_Y = 14;
/** width of the line column; markers and the line are centred in it */
const RAIL_W = 28;
const LINE_W = 4;
const DOT = 16;
const TRAIN_DOT = 28;

/** a box of `size` centred on the stop's point of the line, in whole pixels */
const onStop = (size: number) => ({
  position: "absolute",
  left: (RAIL_W - size) / 2,
  top: STOP_Y - size / 2,
  width: size,
  height: size,
  borderRadius: "50%",
  boxSizing: "border-box",
});

/** the train on the line; `top` overrides the default spot (on the stop itself) */
function TrainMarker({ accent, top }: { accent: string; top?: string }) {
  return (
    <Box
      sx={{
        ...onStop(TRAIN_DOT),
        // moving: glide between the once-a-second updates
        ...(top && { top, transition: "top 1s linear" }),
        bgcolor: accent,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        boxShadow: `0 0 0 4px ${alpha(accent, 0.25)}`,
        zIndex: 2,
      }}
    >
      <TrainIcon sx={{ fontSize: 18, color: "#fff" }} />
    </Box>
  );
}

/** where a stop sits on the line: train at the current stop, filled once reached or at the ends */
function StopMarker({ row, accent, train }: { row: StopRow; accent: string; train: boolean }) {
  if (row.state === "current" && train) return <TrainMarker accent={accent} />;
  const filled = row.state === "passed" || row.isEnd;
  // open rings get a paper fill so the line doesn't show through them
  return (
    <Box
      sx={{
        ...onStop(DOT),
        border: `${LINE_W}px solid ${accent}`,
        bgcolor: filled ? accent : "background.paper",
      }}
    />
  );
}

/**
 * Calling points on a vertical line. The stretch the train has covered is
 * drawn solid in the operator colour, the rest faded. On a live leg the train
 * sits on the stop it's at or approaching, and between two stops while it's
 * running from one to the next (departed, next stop not yet announced).
 */
export function CallTimeline({
  rows,
  accent,
  train = false,
}: {
  rows: StopRow[];
  accent: string;
  /** the leg is live: draw the train */
  train?: boolean;
}) {
  const covered = (r: StopRow) => r.state !== "future";
  // running between stops: no current stop, last reached one has a stop after it
  let between = -1;
  if (train && !rows.some((r) => r.state === "current")) {
    const last = rows.findLastIndex((r) => r.state === "passed");
    if (last >= 0 && last < rows.length - 1) between = last;
  }
  // a running train creeps along its gap, so tick the clock while it does
  const [now, setNow] = useState(ukNowExact);
  useEffect(() => {
    if (between < 0) return;
    setNow(ukNowExact());
    const iv = setInterval(() => setNow(ukNowExact()), 1000);
    return () => clearInterval(iv);
  }, [between]);
  const progress = between >= 0 ? runProgress(rows[between], rows[between + 1], now) : 0;
  // the train runs from touching one dot to touching the next
  const travel = (TRAIN_DOT + DOT) / 2;
  const segment = (on: boolean) => ({
    position: "absolute",
    left: (RAIL_W - LINE_W) / 2,
    width: LINE_W,
    bgcolor: on ? accent : alpha(accent, 0.3),
  });
  return (
    <Box>
      {rows.map((r, i) => (
        <Box key={`${r.station}-${i}`} sx={{ display: "flex", gap: 1 }}>
          <Typography
            variant="body2"
            sx={{
              fontFamily: "monospace",
              width: 48,
              flexShrink: 0,
              pt: "4px",
              color: r.timeColor,
              fontWeight: r.timeBold ? 700 : 400,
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
                {/* solid behind the train, faded ahead of it; the next stop's
                    dot sits one row height + STOP_Y down from this row's top */}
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
          {/* the gap the train is running through opens up to fit it */}
          <Box sx={{ minWidth: 0, pt: "4px", pb: i === between ? 9 : 1.25 }}>
            <Typography
              variant="body2"
              sx={{ fontWeight: r.isEnd || r.state === "current" ? 600 : 400 }}
            >
              {r.station}
            </Typography>
            {r.details.length > 0 && (
              <Typography variant="caption" color="text.secondary" sx={{ display: "block" }}>
                {r.details.join(" · ")}
              </Typography>
            )}
            {r.notes.map((n) => (
              <Typography key={n} variant="caption" sx={{ display: "block", color: "warning.main" }}>
                {n}
              </Typography>
            ))}
          </Box>
        </Box>
      ))}
    </Box>
  );
}
