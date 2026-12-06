import {
  AppBar,
  Box,
  Chip,
  IconButton,
  Link,
  Stack,
  ToggleButton,
  ToggleButtonGroup,
  Toolbar,
  Tooltip,
  Typography,
  alpha,
  useTheme,
} from "@mui/material";
import DarkModeRoundedIcon from "@mui/icons-material/DarkModeRounded";
import LightModeRoundedIcon from "@mui/icons-material/LightModeRounded";
import MenuBookRoundedIcon from "@mui/icons-material/MenuBookRounded";
import OpenInNewRoundedIcon from "@mui/icons-material/OpenInNewRounded";
import SensorsRoundedIcon from "@mui/icons-material/SensorsRounded";
import SettingsBrightnessRoundedIcon from "@mui/icons-material/SettingsBrightnessRounded";
import TrainRoundedIcon from "@mui/icons-material/TrainRounded";
import TuneRoundedIcon from "@mui/icons-material/TuneRounded";
import ViewSidebarRoundedIcon from "@mui/icons-material/ViewSidebarRounded";
import { data } from "../lib/format";

export type TrackingMode = "off" | "rt";
export type ThemePreference = "system" | "light" | "dark";

interface AppHeaderProps {
  tracking: TrackingMode;
  onTrackingChange: (mode: TrackingMode) => void;
  themePref: ThemePreference;
  onCycleTheme: () => void;
  builderOpen: boolean;
  onToggleBuilder: () => void;
  hasShift: boolean;
}

export function AppHeader({
  tracking,
  onTrackingChange,
  themePref,
  onCycleTheme,
  builderOpen,
  onToggleBuilder,
  hasShift,
}: AppHeaderProps) {
  const theme = useTheme();
  const realtime = tracking === "rt";
  const scraped = new Date(data.scrapedAt).toLocaleDateString(undefined, {
    day: "numeric",
    month: "short",
    year: "numeric",
  });

  const ThemeIcon =
    themePref === "dark"
      ? DarkModeRoundedIcon
      : themePref === "light"
        ? LightModeRoundedIcon
        : SettingsBrightnessRoundedIcon;

  const themeLabel =
    themePref === "dark"
      ? "Theme: Dark (click to switch)"
      : themePref === "light"
        ? "Theme: Light (click to switch)"
        : "Theme: System (click to switch)";

  return (
    <AppBar
      position="static"
      elevation={0}
      color="default"
      sx={{
        bgcolor: alpha(theme.palette.background.paper, 0.92),
        backdropFilter: "blur(10px)",
        borderBottom: "1px solid",
        borderColor: "divider",
      }}
    >
      <Toolbar
        sx={{
          minHeight: { xs: 54, sm: 58 },
          px: { xs: 1.5, sm: 2.5 },
          gap: 1.5,
          maxWidth: 1720,
          width: "100%",
          mx: "auto",
        }}
      >
        <Stack direction="row" spacing={1.25} sx={{ alignItems: "center", minWidth: 0 }}>
          {hasShift && (
            <Tooltip title={builderOpen ? "Hide shift builder" : "Show shift builder"}>
              <IconButton
                size="small"
                onClick={onToggleBuilder}
                color={builderOpen ? "primary" : "default"}
                sx={{
                  border: "1px solid",
                  borderColor: builderOpen ? "primary.main" : "divider",
                  borderRadius: 2,
                }}
              >
                <ViewSidebarRoundedIcon fontSize="small" />
              </IconButton>
            </Tooltip>
          )}
          <Box
            sx={{
              width: 34,
              height: 34,
              borderRadius: 2,
              bgcolor: alpha(theme.palette.primary.main, 0.14),
              color: "primary.main",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              flexShrink: 0,
            }}
          >
            <TrainRoundedIcon fontSize="small" />
          </Box>
          <Box sx={{ minWidth: 0 }}>
            <Typography
              variant="subtitle1"
              noWrap
              sx={{ fontWeight: 700, lineHeight: 1.15, fontSize: { xs: "0.95rem", sm: "1.05rem" } }}
            >
              SCR Shift Generator
            </Typography>
            <Typography
              variant="caption"
              color="text.secondary"
              sx={{ display: { xs: "none", md: "block" }, lineHeight: 1.1 }}
            >
              Virtual driver timetable & live tracker
            </Typography>
          </Box>
        </Stack>

        <Box sx={{ flexGrow: 1 }} />

        <ToggleButtonGroup
          exclusive
          size="small"
          value={tracking}
          onChange={(_, v) => v !== null && onTrackingChange(v as TrackingMode)}
          sx={{
            bgcolor: alpha(theme.palette.action.selected, 0.06),
            p: 0.35,
            borderRadius: 2.5,
            "& .MuiToggleButtonGroup-grouped": {
              border: 0,
              borderRadius: "8px !important",
              px: { xs: 1.1, sm: 1.5 },
              py: 0.45,
              fontSize: "0.8rem",
            },
          }}
        >
          <ToggleButton value="off">
            <TuneRoundedIcon sx={{ fontSize: 16, mr: 0.7 }} />
            Planner
          </ToggleButton>
          <ToggleButton
            value="rt"
            sx={{
              "&.Mui-selected": {
                bgcolor: alpha(theme.palette.success.main, 0.16),
                color: "success.main",
                "&:hover": {
                  bgcolor: alpha(theme.palette.success.main, 0.24),
                },
              },
            }}
          >
            <SensorsRoundedIcon
              sx={{ fontSize: 16, mr: 0.7, color: realtime ? "success.main" : "inherit" }}
            />
            Real time
          </ToggleButton>
        </ToggleButtonGroup>

        <Tooltip title={`Route data from SCR Wiki (${scraped})`}>
          <Chip
            component={Link}
            href={data.source}
            target="_blank"
            rel="noreferrer"
            clickable
            size="small"
            variant="outlined"
            icon={<MenuBookRoundedIcon sx={{ fontSize: 15 }} />}
            deleteIcon={<OpenInNewRoundedIcon sx={{ fontSize: 13 }} />}
            onDelete={() => window.open(data.source, "_blank", "noopener,noreferrer")}
            label={`${data.routes.length} routes`}
            sx={{
              display: { xs: "none", sm: "inline-flex" },
              textDecoration: "none",
              color: "text.secondary",
              borderColor: "divider",
            }}
          />
        </Tooltip>

        <Tooltip title={themeLabel}>
          <IconButton
            size="small"
            onClick={onCycleTheme}
            sx={{ border: "1px solid", borderColor: "divider", borderRadius: 2 }}
          >
            <ThemeIcon fontSize="small" />
          </IconButton>
        </Tooltip>
      </Toolbar>
    </AppBar>
  );
}
