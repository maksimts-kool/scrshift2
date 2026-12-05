import { useState } from "react";
import { Box, Button, Chip, Stack, Tooltip, Typography } from "@mui/material";
import CircleIcon from "@mui/icons-material/Circle";
import FolderOpenIcon from "@mui/icons-material/FolderOpen";
import type { RtStatus } from "../../../core/realtime/types";
import { openLogFolder } from "../services/companion-api";

/** green = in SCR and live, amber = waiting for the game, red = problem */
function dotColor(st: RtStatus): string {
  if (st.phase === "ready") return "success.main";
  if (st.phase === "error" || st.phase === "no-log") return "error.main";
  return "warning.main";
}

/** last path component, whichever separator the OS uses */
const baseName = (p: string) => p.split(/[\\/]/).pop() ?? p;

/** One line about the log watcher: status, which log, and a way to open its folder. */
export function ConnectionStatus({ st }: { st: RtStatus }) {
  const [openError, setOpenError] = useState<string | null>(null);
  const onOpen = () => {
    setOpenError(null);
    openLogFolder().catch((e: unknown) => setOpenError(String((e as Error)?.message ?? e)));
  };
  return (
    <Box>
      <Stack direction="row" spacing={1} sx={{ alignItems: "center", flexWrap: "wrap", rowGap: 1 }}>
        <Chip
          size="small"
          variant="outlined"
          icon={<CircleIcon sx={{ fontSize: "10px !important", color: `${dotColor(st)} !important` }} />}
          label={st.summary}
        />
        {st.logFile && (
          <Tooltip title={st.logFile}>
            <Typography
              variant="caption"
              color="text.secondary"
              sx={{ fontFamily: "monospace", overflow: "hidden", textOverflow: "ellipsis", minWidth: 0, flexShrink: 1 }}
              noWrap
            >
              {baseName(st.logFile)}
            </Typography>
          </Tooltip>
        )}
        <Box sx={{ flexGrow: 1 }} />
        <Button size="small" startIcon={<FolderOpenIcon />} onClick={onOpen} sx={{ textTransform: "none" }}>
          Roblox logs
        </Button>
      </Stack>
      {openError && (
        <Typography variant="caption" color="error" sx={{ display: "block", mt: 0.5 }}>
          {openError}
        </Typography>
      )}
    </Box>
  );
}
