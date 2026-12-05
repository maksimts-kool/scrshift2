import { useEffect, useState } from "react";
import {
  Alert,
  Box,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  FormControlLabel,
  Stack,
  Switch,
  TextField,
  ToggleButton,
  ToggleButtonGroup,
  Typography,
} from "@mui/material";
import {
  checkHelperUpdate,
  helperInfo,
  installHelperUpdate,
  saveHelperSettings,
  shortVersion,
  type HelperInfo,
  type HelperSettings,
} from "../../realtime";
import type { Settings, ThemeMode } from "../services/settings";
import { useSettings } from "../hooks/useSettings";

const errorText = (e: unknown) => String((e as Error)?.message ?? e);
const sameHelperSettings = (a: HelperSettings, b: HelperSettings) =>
  a.logDir === b.logDir && a.checkUpdates === b.checkUpdates;

/** The helper's part of the dialog: its log folder, updates and version. */
function HelperSection({
  info,
  draft,
  onDraft,
  onInfo,
}: {
  info: HelperInfo;
  draft: HelperSettings;
  onDraft: (d: HelperSettings) => void;
  onInfo: (i: HelperInfo) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { update } = info;

  // a check runs in the helper: ask again until it's done
  useEffect(() => {
    if (!update.checking) return;
    const t = setTimeout(() => helperInfo().then(onInfo, () => {}), 1000);
    return () => clearTimeout(t);
  }, [update.checking, update.checkedAtMs, onInfo]);

  const run = (action: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    action()
      .then(() => helperInfo().then(onInfo))
      .catch((e: unknown) => setError(errorText(e)))
      .finally(() => setBusy(false));
  };

  return (
    <>
      <Box>
        <Typography variant="overline" color="text.secondary" sx={{ display: "block" }}>
          Roblox log folder
        </Typography>
        <TextField
          fullWidth
          size="small"
          value={draft.logDir ?? ""}
          onChange={(e) => onDraft({ ...draft, logDir: e.target.value || null })}
          placeholder={info.defaultLogDirs[0] ?? ""}
          helperText="Leave empty to use Roblox's usual folder (shown greyed out). The helper reads it on this PC."
          slotProps={{ htmlInput: { spellCheck: false, style: { fontFamily: "monospace" } } }}
        />
      </Box>

      <Box>
        <Typography variant="overline" color="text.secondary" sx={{ display: "block" }}>
          Helper updates
        </Typography>
        <FormControlLabel
          control={
            <Switch
              checked={draft.checkUpdates}
              onChange={(e) => onDraft({ ...draft, checkUpdates: e.target.checked })}
            />
          }
          label="Let the helper check for updates"
        />
        <Stack direction="row" spacing={2} sx={{ alignItems: "center", mt: 1 }}>
          {update.available ? (
            <Button
              size="small"
              variant="contained"
              disabled={busy || update.installing}
              onClick={() => run(installHelperUpdate)}
              sx={{ textTransform: "none" }}
            >
              {update.installing ? "Installing…" : `Install ${shortVersion(update.available)} and restart`}
            </Button>
          ) : (
            <Button
              size="small"
              variant="outlined"
              disabled={busy || update.checking}
              onClick={() => run(checkHelperUpdate)}
              sx={{ textTransform: "none" }}
            >
              {update.checking ? "Checking…" : "Check now"}
            </Button>
          )}
          <Typography variant="body2" color="text.secondary">
            {update.available
              ? `Version ${shortVersion(update.available)} is available.`
              : update.checkedAtMs && !update.checking && !update.error
                ? "The helper is up to date."
                : ""}
          </Typography>
        </Stack>
        {(error ?? update.error) && (
          <Typography variant="caption" color="error" sx={{ display: "block", mt: 0.5 }}>
            Update failed: {error ?? update.error}
          </Typography>
        )}
      </Box>

      <Typography variant="caption" color="text.secondary">
        {info.name} {shortVersion(info.version)} · {info.os} {info.arch}
      </Typography>
    </>
  );
}

/** the form, mounted fresh each time the dialog opens so it starts from the saved values */
function SettingsForm({ onClose }: { onClose: () => void }) {
  const { settings, save } = useSettings();
  const [draft, setDraft] = useState<Settings>(settings);
  /** undefined = still asking the helper, null = no (paired) helper */
  const [info, setInfo] = useState<HelperInfo | null | undefined>(undefined);
  const [helperDraft, setHelperDraft] = useState<HelperSettings | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    helperInfo().then(
      (i) => {
        if (!alive) return;
        setInfo(i);
        setHelperDraft(i.settings);
      },
      () => alive && setInfo(null),
    );
    return () => {
      alive = false;
    };
  }, []);

  const onSave = async () => {
    setSaving(true);
    setError(null);
    try {
      save(draft);
      if (info && helperDraft && !sameHelperSettings(info.settings, helperDraft)) {
        await saveHelperSettings(helperDraft);
      }
      onClose();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <DialogContent>
        <Stack spacing={3} sx={{ pt: 1 }}>
          <Box>
            <Typography variant="overline" color="text.secondary" sx={{ display: "block" }}>
              Appearance
            </Typography>
            <ToggleButtonGroup
              exclusive
              size="small"
              value={draft.theme}
              onChange={(_, v: ThemeMode | null) => v && setDraft({ ...draft, theme: v })}
            >
              <ToggleButton value="system" sx={{ textTransform: "none" }}>
                System
              </ToggleButton>
              <ToggleButton value="light" sx={{ textTransform: "none" }}>
                Light
              </ToggleButton>
              <ToggleButton value="dark" sx={{ textTransform: "none" }}>
                Dark
              </ToggleButton>
            </ToggleButtonGroup>
          </Box>

          {info && helperDraft ? (
            <HelperSection info={info} draft={helperDraft} onDraft={setHelperDraft} onInfo={setInfo} />
          ) : (
            info === null && (
              <Typography variant="body2" color="text.secondary">
                The Roblox log folder and helper updates are set here while the SCR Shift Helper
                runs and this site is connected to it (switch Real time on).
              </Typography>
            )
          )}

          {error && <Alert severity="error">Couldn't save the settings: {error}</Alert>}
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>Cancel</Button>
        <Button variant="contained" disabled={saving} onClick={() => void onSave()}>
          Save
        </Button>
      </DialogActions>
    </>
  );
}

export function SettingsDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <Dialog open={open} onClose={onClose} fullWidth maxWidth="sm">
      <DialogTitle>Settings</DialogTitle>
      {open && <SettingsForm onClose={onClose} />}
    </Dialog>
  );
}
