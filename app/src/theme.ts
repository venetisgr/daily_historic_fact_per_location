import { Platform } from "react-native";

/** Archive-paper palette: warm ground, ink text, one oxblood accent. */
export const colors = {
  paper: "#F4EFE6",
  card: "#FBF8F2",
  ink: "#1F1B16",
  inkSoft: "#5B5247",
  inkFaint: "#8C8273",
  rule: "#DDD3C2",
  accent: "#8A2B1D",
  accentSoft: "#EFE0D8",
};

export const fonts = {
  serif: Platform.select({ ios: "Georgia", android: "serif", default: "Georgia, 'Iowan Old Style', 'Times New Roman', serif" }),
  sans: Platform.select({
    ios: "System",
    android: "sans-serif",
    default: "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif",
  }),
  mono: Platform.select({ ios: "Menlo", android: "monospace", default: "ui-monospace, Menlo, Consolas, monospace" }),
};

export const space = { xs: 4, sm: 8, md: 16, lg: 24, xl: 32 };
