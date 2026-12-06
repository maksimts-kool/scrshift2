import { alpha, createTheme } from "@mui/material";

export function createAppTheme(mode: "light" | "dark") {
  const isDark = mode === "dark";
  return createTheme({
    palette: {
      mode,
      primary: {
        main: "#0096EE",
      },
      success: {
        main: isDark ? "#34d399" : "#15803d",
      },
      warning: {
        main: isDark ? "#fbbf24" : "#d97706",
      },
      info: {
        main: isDark ? "#38bdf8" : "#0284c7",
      },
      background: {
        default: isDark ? "#0b111b" : "#f3f6fa",
        paper: isDark ? "#121a27" : "#ffffff",
      },
      divider: isDark ? alpha("#cbd5e1", 0.12) : alpha("#0f172a", 0.1),
    },
    shape: {
      borderRadius: 12,
    },
    typography: {
      fontFamily:
        '"Inter", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Oxygen, Ubuntu, Cantarell, sans-serif',
      h5: { fontWeight: 700, letterSpacing: "-0.015em" },
      h6: { fontWeight: 700, letterSpacing: "-0.01em" },
      subtitle1: { fontWeight: 600 },
      subtitle2: { fontWeight: 600 },
      overline: {
        fontWeight: 700,
        letterSpacing: "0.08em",
        fontSize: "0.7rem",
        lineHeight: 1.8,
      },
      button: {
        textTransform: "none",
        fontWeight: 600,
      },
    },
    components: {
      MuiCssBaseline: {
        styleOverrides: {
          body: {
            fontVariantNumeric: "tabular-nums",
          },
        },
      },
      MuiPaper: {
        defaultProps: {
          elevation: 0,
        },
        styleOverrides: {
          root: ({ theme }) => ({
            backgroundImage: "none",
            borderColor: theme.palette.divider,
          }),
        },
      },
      MuiCard: {
        defaultProps: {
          variant: "outlined",
        },
        styleOverrides: {
          root: {
            backgroundImage: "none",
          },
        },
      },
      MuiChip: {
        styleOverrides: {
          root: {
            fontWeight: 500,
            borderRadius: 8,
          },
          sizeSmall: {
            height: 24,
            fontSize: "0.75rem",
          },
        },
      },
      MuiButton: {
        styleOverrides: {
          root: {
            borderRadius: 10,
          },
        },
      },
      MuiToggleButton: {
        styleOverrides: {
          root: {
            borderRadius: 10,
            textTransform: "none",
            fontWeight: 600,
          },
        },
      },
      MuiTooltip: {
        defaultProps: {
          arrow: true,
        },
      },
    },
  });
}
