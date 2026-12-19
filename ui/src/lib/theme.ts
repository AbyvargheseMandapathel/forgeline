import type { ITheme } from "@xterm/xterm";

export interface ThemeDef {
  id: string;
  name: string;
  dark: boolean;
  swatch: [string, string, string];
  terminal: ITheme;
}

const ansiDark = (o: Partial<ITheme>): ITheme => ({
  black: "#3b4252", red: "#f7768e", green: "#9ece6a", yellow: "#e0af68", blue: "#7aa2f7", magenta: "#bb9af7", cyan: "#7dcfff", white: "#c0caf5",
  brightBlack: "#5b6482", brightRed: "#ff8fa3", brightGreen: "#b9f27c", brightYellow: "#ffc777", brightBlue: "#8db4ff", brightMagenta: "#caa9fa", brightCyan: "#9ae1ff", brightWhite: "#e6ebff",
  ...o,
});

export const THEMES: ThemeDef[] = [
  { id: "midnight", name: "Midnight", dark: true, swatch: ["#0b0d12", "#151925", "#ff7a2f"], terminal: ansiDark({ background: "#0b0d12", foreground: "#d6dcf0", cursor: "#9aa7ff", selectionBackground: "#2c3566aa" }) },
  { id: "graphite", name: "Graphite", dark: true, swatch: ["#121212", "#1e1e1f", "#e5e5e5"], terminal: ansiDark({ background: "#121212", foreground: "#dcdcdc", cursor: "#f0f0f0", selectionBackground: "#44444499", blue: "#7fb0ff" }) },
  { id: "aurora", name: "Aurora", dark: true, swatch: ["#0d0b17", "#171329", "#b78cff"], terminal: ansiDark({ background: "#0d0b17", foreground: "#e0d9f5", cursor: "#c9a8ff", selectionBackground: "#43307a99", magenta: "#d0a2ff" }) },
  { id: "nord", name: "Nord", dark: true, swatch: ["#2e3440", "#3b4252", "#88c0d0"], terminal: { background: "#2e3440", foreground: "#d8dee9", cursor: "#d8dee9", selectionBackground: "#434c5eaa", black: "#3b4252", red: "#bf616a", green: "#a3be8c", yellow: "#ebcb8b", blue: "#81a1c1", magenta: "#b48ead", cyan: "#88c0d0", white: "#e5e9f0", brightBlack: "#4c566a", brightRed: "#bf616a", brightGreen: "#a3be8c", brightYellow: "#ebcb8b", brightBlue: "#81a1c1", brightMagenta: "#b48ead", brightCyan: "#8fbcbb", brightWhite: "#eceff4" } },
  { id: "rose", name: "Rosé", dark: true, swatch: ["#14101a", "#211a29", "#f4a3c0"], terminal: ansiDark({ background: "#14101a", foreground: "#eadff0", cursor: "#f4a3c0", selectionBackground: "#5a2f4999", red: "#f38ba8", magenta: "#f5b8d0" }) },
  { id: "dawn", name: "Dawn (light)", dark: false, swatch: ["#fbfbfd", "#eef0f6", "#4f5ef0"], terminal: { background: "#fbfbfd", foreground: "#2b3042", cursor: "#4f5ef0", selectionBackground: "#c9d0ff99", black: "#2b3042", red: "#d1365b", green: "#2f8f4e", yellow: "#a8730a", blue: "#3b5bdb", magenta: "#8e44ad", cyan: "#0e8aa6", white: "#8a90a6", brightBlack: "#5d6580", brightRed: "#e04a6f", brightGreen: "#37a35b", brightYellow: "#c28512", brightBlue: "#4f6bea", brightMagenta: "#a35bc4", brightCyan: "#1aa0bf", brightWhite: "#1b1f2e" } },
];

export const themeById = (id: string): ThemeDef => THEMES.find((t) => t.id === id) ?? THEMES[0];

export const ACCENTS = ["#ff7a2f", "#b78cff", "#f472b6", "#fb923c", "#fbbf24", "#34d399", "#2dd4bf", "#60a5fa"];

function hexToRgb(h: string): [number, number, number] {
  const m = h.replace("#", "");
  const n = parseInt(m.length === 3 ? m.split("").map((c) => c + c).join("") : m, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** Readable text colour on top of an accent background. */
function onAccent(hex: string): string {
  const [r, g, b] = hexToRgb(hex);
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255 > 0.62 ? "#0b0d12" : "#ffffff";
}

export function applyTheme(themeId: string, accent: string, scale: number) {
  const root = document.documentElement;
  const t = themeById(themeId);
  root.dataset.theme = t.id;
  root.style.setProperty("--accent", accent);
  root.style.setProperty("--accent-fg", onAccent(accent));
  const [r, g, b] = hexToRgb(accent);
  root.style.setProperty("--accent-rgb", `${r}, ${g}, ${b}`);
  root.style.fontSize = `${Math.round(13 * scale * 100) / 100}px`;
  root.style.colorScheme = t.dark ? "dark" : "light";
}
