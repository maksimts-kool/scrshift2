import { AppBar, IconButton, Toolbar, Tooltip, Typography } from "@mui/material";
import SettingsIcon from "@mui/icons-material/Settings";
import TrainIcon from "@mui/icons-material/Train";
import { data } from "../../data";
import { ExternalLink } from "../ui";

const scraped = new Date(data.scrapedAt).toLocaleDateString(undefined, {
  day: "numeric",
  month: "short",
  year: "numeric",
});

export function AppHeader({ onOpenSettings }: { onOpenSettings: () => void }) {
  return (
    <AppBar position="sticky" elevation={1} color="default">
      <Toolbar>
        <TrainIcon sx={{ mr: 1.5, color: "primary.main" }} />
        <Typography variant="h6" sx={{ flexGrow: 1 }}>
          SCR Virtual Shift Generator
        </Typography>
        <Typography
          variant="caption"
          color="text.secondary"
          sx={{ display: { xs: "none", sm: "block" } }}
        >
          {data.routes.length} routes · <ExternalLink href={data.source}>SCR Wiki</ExternalLink> ·{" "}
          {scraped}
        </Typography>
        <Tooltip title="Settings">
          <IconButton edge="end" onClick={onOpenSettings} sx={{ ml: 1 }} aria-label="Settings">
            <SettingsIcon />
          </IconButton>
        </Tooltip>
      </Toolbar>
    </AppBar>
  );
}
