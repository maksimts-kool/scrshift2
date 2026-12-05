import { useState } from "react";
import { Alert, Container, Paper, Stack, Typography } from "@mui/material";
import TrainIcon from "@mui/icons-material/Train";
import { AppFooter, AppHeader } from "../components/layout";
import type { Shift } from "../core/generator/types";
import { liveTrainText } from "../core/realtime/matching";
import { shiftFromId, shiftId } from "../core/shifts/shiftId";
import { data } from "../data";
import { ShiftGenerator, ShiftView, type Tracking } from "../features/planner";
import { RealtimeDashboard, saveProgress, useRealtime } from "../features/realtime";
import { SettingsDialog, UpdateNotice, useSettings, useUpdater } from "../features/settings";
import { readUrl, usePopState, useUrlSync } from "./router";

/** the app's starting state, read from the address it was opened at */
function bootFromUrl() {
  const url = readUrl();
  const shift = url.id ? shiftFromId(data, url.id, url.train) : null;
  return { tracking: url.tracking, shift, badLink: url.id != null && shift == null };
}

export default function App() {
  const [boot] = useState(bootFromUrl);
  const [shift, setShift] = useState<Shift | null>(boot.shift);
  const [selectedTrain, setSelectedTrain] = useState<string | null>(boot.shift?.train ?? null);
  /** opened a /realtime/<id> link that no longer makes a valid shift */
  const [badLink, setBadLink] = useState(boot.badLink);
  const [tracking, setTracking] = useState<Tracking>(boot.tracking);
  const [settingsOpen, setSettingsOpen] = useState(false);

  const realtime = tracking === "rt";
  const rt = useRealtime(realtime, shift);
  const { settings, loaded, info } = useSettings();
  const updater = useUpdater(loaded && settings.checkUpdates);

  useUrlSync(tracking, shift, selectedTrain);
  usePopState((url) => {
    setTracking(url.tracking);
    setBadLink(false);
    if (url.tracking === "off") return; // the planner keeps whatever shift is on screen
    const next = !url.id
      ? null
      : shift && shiftId(shift) === url.id
        ? shift
        : shiftFromId(data, url.id, url.train);
    if (url.id && !next) setBadLink(true);
    setShift(next);
    setSelectedTrain(
      next && url.train && next.trainRoster.includes(url.train) ? url.train : (next?.train ?? null),
    );
  });

  const onGenerate = (next: Shift | null) => {
    // a new shift starts fresh, even if it happens to repeat an earlier id
    if (realtime && next) saveProgress(shiftId(next), null);
    setSelectedTrain(next?.train ?? null);
    setShift(next);
    setBadLink(false);
  };

  return (
    <>
      <AppHeader onOpenSettings={() => setSettingsOpen(true)} />
      <Container maxWidth="md" sx={{ py: 4 }}>
        <Stack spacing={3}>
          <UpdateNotice updater={updater} current={info?.version ?? null} />
          <ShiftGenerator
            tracking={tracking}
            onTrackingChange={setTracking}
            initialOperator={boot.shift?.operator ?? null}
            hasShift={shift != null}
            onGenerate={onGenerate}
          />

          {badLink && (
            <Alert severity="warning" onClose={() => setBadLink(false)}>
              This shift link is no longer valid — generate a new shift.
            </Alert>
          )}
          {realtime && (
            <RealtimeDashboard rt={rt} shift={shift} onOpenSettings={() => setSettingsOpen(true)} />
          )}

          {shift ? (
            <ShiftView
              shift={shift}
              selectedTrain={selectedTrain}
              onSelectTrain={setSelectedTrain}
              liveTrain={realtime && rt.live ? liveTrainText(rt.live) : null}
              rt={realtime && rt.live && rt.starts ? { live: rt.live, starts: rt.starts } : undefined}
            />
          ) : (
            <Paper variant="outlined" sx={{ p: 6, textAlign: "center", color: "text.secondary" }}>
              <TrainIcon sx={{ fontSize: 48, mb: 1 }} />
              <Typography>Pick an operator and length, then generate a shift.</Typography>
            </Paper>
          )}

          <AppFooter />
        </Stack>
      </Container>
      <SettingsDialog open={settingsOpen} onClose={() => setSettingsOpen(false)} updater={updater} />
    </>
  );
}
