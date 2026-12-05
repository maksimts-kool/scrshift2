import ElectricBoltIcon from "@mui/icons-material/ElectricBolt";
import EvStationIcon from "@mui/icons-material/EvStation";
import LocalGasStationIcon from "@mui/icons-material/LocalGasStation";
import type { SvgIconComponent } from "@mui/icons-material";
import type { Train } from "../../core/generator/types";
import { TRACTION_STYLE } from "../../theme";

const ICONS: Record<Train["traction"], SvgIconComponent> = {
  electric: ElectricBoltIcon,
  diesel: LocalGasStationIcon,
  bimode: EvStationIcon,
};

/** small coloured icon for a traction type */
export function TractionIcon({ traction, sx }: { traction: Train["traction"]; sx?: object }) {
  const Icon = ICONS[traction];
  return <Icon sx={{ fontSize: 16, color: `${TRACTION_STYLE[traction].color} !important`, ...sx }} />;
}
