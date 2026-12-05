import {
  Accordion,
  AccordionDetails,
  AccordionSummary,
  Box,
  Card,
  CardContent,
  Chip,
  Stack,
  Typography,
} from "@mui/material";
import CheckCircleIcon from "@mui/icons-material/CheckCircle";
import ExpandMoreIcon from "@mui/icons-material/ExpandMore";
import SensorsIcon from "@mui/icons-material/Sensors";
import type { ShiftLeg } from "../../../core/generator/types";
import { ukFormat } from "../../../core/realtime/clock";
import type { LegLiveStatus, SiteService } from "../../../core/realtime/types";
import { operatorColor } from "../../../data";
import { TIME_COLORS } from "../../../theme";
import { CallTimeline } from "../../realtime/components/CallTimeline";
import { fmtSite, liveStopRow } from "../../realtime/format";
import { fmtDuration, fmtOffset } from "../format";

/** Per-leg live payload handed down from the tracked shift state. */
export interface LegRt {
  status: LegLiveStatus;
  service: SiteService | null;
  /** estimated/actual departure, minutes since UK midnight */
  startMin: number;
}

/** One leg of the shift: route, times, and its calling points on a timeline. */
export function ShiftLegCard({ leg, index, rt }: { leg: ShiftLeg; index: number; rt?: LegRt }) {
  const color = operatorColor(leg.route.operator);
  const live = rt?.service ?? null;

  // header times: on live/done legs each side gets the timeline colour code
  // (blue = happened, green = still to come, orange = late estimate)
  let depart: string;
  let arrive: string;
  let departColor: string | undefined;
  let arriveColor: string | undefined;
  if (rt) {
    const first = live?.calls[0];
    const last = live ? live.calls[live.calls.length - 1] : null;
    const dep = fmtSite(first?.departed ?? first?.arrived ?? null);
    const arrActual = fmtSite(last?.arrived ?? null);
    const arr = arrActual ?? last?.estimated ?? last?.scheduled ?? null;
    depart = dep ?? ukFormat(rt.startMin);
    arrive = (live ? arr : null) ?? ukFormat(rt.startMin + leg.durationMin);
    if (rt.status !== "pending") {
      departColor = dep != null ? TIME_COLORS.passed : TIME_COLORS.upcoming;
      arriveColor =
        arrActual != null
          ? TIME_COLORS.passed
          : last?.estimated != null
            ? TIME_COLORS.late
            : TIME_COLORS.upcoming;
    }
  } else {
    depart = fmtOffset(leg.departOffsetMin);
    arrive = fmtOffset(leg.departOffsetMin + leg.durationMin);
  }

  const statusChip =
    rt?.status === "live" ? (
      <Chip size="small" color="success" icon={<SensorsIcon />} label="LIVE" sx={{ fontWeight: 700 }} />
    ) : rt?.status === "done" ? (
      <Chip size="small" color="info" variant="outlined" icon={<CheckCircleIcon />} label="Done" />
    ) : rt ? (
      <Chip size="small" variant="outlined" label="Est." />
    ) : null;

  return (
    <Card
      variant="outlined"
      sx={{
        borderLeft: `5px solid ${color}`,
        ...(rt?.status === "live" && { borderColor: "success.main" }),
      }}
    >
      <CardContent sx={{ pb: 1, "&:last-child": { pb: 1 } }}>
        <Box sx={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 1.5 }}>
          <Chip size="small" label={`Leg ${index + 1}`} sx={{ bgcolor: color, color: "#fff", fontWeight: 600 }} />
          {statusChip}
          <Typography variant="h6" component="span" sx={{ fontFamily: "monospace" }}>
            {live?.headcode ? `${live.headcode} ` : ""}
            {leg.route.code}
          </Typography>
          <Typography variant="h6" component="span" sx={{ flexGrow: 1, fontWeight: 400 }}>
            {leg.from} → {leg.to}
          </Typography>
          <Typography variant="body1" sx={{ fontFamily: "monospace" }}>
            <Box component="span" sx={{ color: departColor, fontWeight: departColor ? 700 : 400 }}>
              {depart}
            </Box>
            {" → "}
            <Box component="span" sx={{ color: arriveColor, fontWeight: arriveColor ? 700 : 400 }}>
              {arrive}
            </Box>
          </Typography>
        </Box>
        <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5 }}>
          {fmtDuration(leg.durationMin)} · {leg.calls.length} calls · {leg.route.points} pts ·{" "}
          {leg.route.xp} XP{leg.reversed ? " · reverse direction" : ""}
          {live?.unit ? ` · unit ${live.unit}` : ""}
        </Typography>
        {rt?.status === "live" && live?.status && (
          <Typography variant="body2" sx={{ mt: 0.5, color: "success.main", fontWeight: 600 }}>
            {live.status}
          </Typography>
        )}
        <Accordion
          key={rt?.status ?? "plain"}
          disableGutters
          elevation={0}
          defaultExpanded={rt?.status === "live"}
          sx={{ bgcolor: "transparent", "&:before": { display: "none" }, mt: 0.5 }}
        >
          <AccordionSummary expandIcon={<ExpandMoreIcon />} sx={{ px: 0, minHeight: 36 }}>
            <Typography variant="body2">Calling points</Typography>
          </AccordionSummary>
          <AccordionDetails sx={{ px: 0, pt: 0 }}>
            {live ? (
              <Stack spacing={0.5}>
                {/* the "This service is running N minutes late" banner is dropped —
                    the orange times + per-call "+N min" already say it */}
                {live.notices
                  .filter((n) => !/\brunning\b.*\blate\b|\blate by\b/i.test(n))
                  .map((n) => (
                    <Typography key={n} variant="caption" sx={{ color: "warning.main" }}>
                      {n}
                    </Typography>
                  ))}
                <CallTimeline
                  rows={live.calls.map((_, i) => liveStopRow(live, i))}
                  accent={color}
                  train={rt?.status === "live"}
                />
              </Stack>
            ) : (
              <CallTimeline
                rows={leg.calls.map((call, i) => ({
                  time: rt
                    ? ukFormat(rt.startMin + call.minutesIntoLeg)
                    : fmtOffset(leg.departOffsetMin + call.minutesIntoLeg),
                  timeColor: "text.secondary",
                  timeBold: false,
                  station: call.name,
                  state: "future",
                  isEnd: i === 0 || i === leg.calls.length - 1,
                  details: [],
                  notes: [],
                }))}
                accent={color}
              />
            )}
          </AccordionDetails>
        </Accordion>
      </CardContent>
    </Card>
  );
}
