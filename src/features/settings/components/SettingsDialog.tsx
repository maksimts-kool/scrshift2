import { useState } from "react";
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
import { shortVersion, type Settings, type ThemeMode } from "../services/settings";
import { useSettings } from "../hooks/useSettings";
import type { UpdaterState } from "../hooks/useUpdater";

/** the form, mounted fresh each time the dialog opens so it starts from the saved values */
function SettingsForm({ updater, onClose }: { updater: UpdaterState; onClose: () => void }) {
  const { settings, info, save, error } = useSettings();
  const [draft, setDraft] = useState<Settings>(settings);
  const [saving, setSaving] = useState(false);
  const set = (patch: Partial<Settings>) => setDraft((d) => ({ ...d, ...patch }));

  const onSave = async () => {
    setSaving(true);
    try {
      await save(draft);
      onClose();
    } catch {
      // shown from `error`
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
              onChange={(_, v: ThemeMode | null) => v && set({ theme: v })}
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

          {info && (
            <Box>
              <Typography variant="overline" color="text.secondary" sx={{ display: "block" }}>
                Roblox log folder
              </Typography>
              <TextField
                fullWidth
                size="small"
                value={draft.logDir ?? ""}
                onChange={(e) => set({ logDir: e.target.value || null })}
                placeholder={info.defaultLogDirs[0] ?? ""}
                helperText="Leave empty to use Roblox's usual folder (shown greyed out)."
                slotProps={{ htmlInput: { spellCheck: false, style: { fontFamily: "monospace" } } }}
              />
            </Box>
          )}

          {updater.supported && (
            <Box>
              <Typography variant="overline" color="text.secondary" sx={{ display: "block" }}>
                Updates
              </Typography>
              <FormControlLabel
                control={
                  <Switch
                    checked={draft.checkUpdates}
                    onChange={(e) => set({ checkUpdates: e.target.checked })}
                  />
                }
                label="Check for updates at start-up"
              />
              <Stack direction="row" spacing={2} sx={{ alignItems: "center", mt: 1 }}>
                <Button
                  size="small"
                  variant="outlined"
                  disabled={updater.checking}
                  onClick={() => void updater.check()}
                  sx={{ textTransform: "none" }}
                >
                  {updater.checking ? "Checking…" : "Check now"}
                </Button>
                <Typography variant="body2" color="text.secondary">
                  {updater.update
                    ? `Version ${shortVersion(updater.update.version)} is available.`
                    : updater.upToDate
                      ? "You have the latest version."
                      : ""}
                </Typography>
              </Stack>
              {updater.error && (
                <Typography variant="caption" color="error" sx={{ display: "block", mt: 0.5 }}>
                  Update check failed: {updater.error}
                </Typography>
              )}
            </Box>
          )}

          {error && <Alert severity="error">Couldn't save the settings: {error}</Alert>}

          {info && (
            <Typography variant="caption" color="text.secondary">
              {info.name} {shortVersion(info.version)} · {info.os} {info.arch}
            </Typography>
          )}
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

export function SettingsDialog({
  open,
  onClose,
  updater,
}: {
  open: boolean;
  onClose: () => void;
  updater: UpdaterState;
}) {
  return (
    <Dialog open={open} onClose={onClose} fullWidth maxWidth="sm">
      <DialogTitle>Settings</DialogTitle>
      {open && <SettingsForm updater={updater} onClose={onClose} />}
    </Dialog>
  );
}
