// Hotkey registry + matcher. Chords look like "ctrl+shift+p".

export interface HotkeyDef {
  id: string;
  label: string;
  category: "Navigation" | "Workspace" | "Terminal" | "Layout" | "Panels" | "General";
  chord: string;
  /** Extra default chords. Bare Ctrl+letter chords are ignored while a terminal has focus. */
  alt?: string[];
}

export const HOTKEYS: HotkeyDef[] = [
  { id: "palette", label: "Command palette", category: "General", chord: "ctrl+shift+p", alt: ["ctrl+k"] },
  { id: "quickOpen", label: "Quick open file", category: "Navigation", chord: "ctrl+shift+o", alt: ["ctrl+p"] },
  { id: "newWorkspace", label: "New workspace", category: "Workspace", chord: "ctrl+shift+n", alt: ["ctrl+n"] },
  { id: "addProject", label: "Add project", category: "Workspace", chord: "ctrl+alt+o" },
  { id: "newTerminal", label: "New terminal", category: "Terminal", chord: "ctrl+shift+t" },
  { id: "newAgent", label: "New agent session", category: "Terminal", chord: "ctrl+shift+a" },
  { id: "closePane", label: "Close pane", category: "Layout", chord: "ctrl+shift+w" },
  { id: "splitRight", label: "Split right", category: "Layout", chord: "ctrl+shift+d" },
  { id: "splitDown", label: "Split down", category: "Layout", chord: "ctrl+shift+e" },
  { id: "nextPane", label: "Next pane", category: "Layout", chord: "ctrl+alt+right" },
  { id: "prevPane", label: "Previous pane", category: "Layout", chord: "ctrl+alt+left" },
  { id: "nextTab", label: "Next tab", category: "Layout", chord: "ctrl+tab" },
  { id: "prevTab", label: "Previous tab", category: "Layout", chord: "ctrl+shift+tab" },
  { id: "newTab", label: "New tab", category: "Layout", chord: "ctrl+alt+t" },
  { id: "closeTab", label: "Close tab", category: "Layout", chord: "ctrl+alt+w" },
  { id: "toggleSidebar", label: "Toggle sidebar", category: "Panels", chord: "ctrl+alt+b", alt: ["ctrl+b"] },
  { id: "toggleRight", label: "Toggle side panel", category: "Panels", chord: "ctrl+alt+j", alt: ["ctrl+j"] },
  { id: "panelChanges", label: "Show changes", category: "Panels", chord: "ctrl+shift+g" },
  { id: "panelFiles", label: "Show files", category: "Panels", chord: "ctrl+shift+f" },
  { id: "panelPr", label: "Show pull request", category: "Panels", chord: "ctrl+shift+r" },
  { id: "panelPorts", label: "Show ports", category: "Panels", chord: "ctrl+shift+u" },
  { id: "settings", label: "Open settings", category: "General", chord: "ctrl+," },
  { id: "prevWorkspace", label: "Previous workspace", category: "Workspace", chord: "ctrl+alt+up" },
  { id: "nextWorkspace", label: "Next workspace", category: "Workspace", chord: "ctrl+alt+down" },
  { id: "back", label: "Navigate back", category: "Navigation", chord: "ctrl+alt+[" },
  { id: "forward", label: "Navigate forward", category: "Navigation", chord: "ctrl+alt+]" },
  { id: "openBrowser", label: "Open browser pane", category: "Layout", chord: "ctrl+alt+l" },
  { id: "openEditor", label: "Open in external editor", category: "Workspace", chord: "ctrl+shift+i" },
  ...Array.from({ length: 9 }, (_, i): HotkeyDef => ({ id: `workspace${i + 1}`, label: `Jump to workspace ${i + 1}`, category: "Workspace", chord: `ctrl+${i + 1}` })),
];

const ALIASES: Record<string, string> = {
  control: "ctrl", cmd: "ctrl", meta: "ctrl", option: "alt", esc: "escape", return: "enter", del: "delete",
  arrowup: "up", arrowdown: "down", arrowleft: "left", arrowright: "right", " ": "space",
};

export function normalizeChord(chord: string): string {
  const parts = chord.toLowerCase().split("+").map((p) => ALIASES[p.trim()] ?? p.trim()).filter(Boolean);
  const mods = ["ctrl", "alt", "shift"].filter((m) => parts.includes(m));
  const key = parts.filter((p) => !["ctrl", "alt", "shift"].includes(p)).pop() ?? "";
  return [...mods, key].join("+");
}

export function chordFromEvent(e: KeyboardEvent): string | null {
  const k = (ALIASES[e.key.toLowerCase()] ?? e.key.toLowerCase());
  if (["control", "shift", "alt", "meta", "ctrl"].includes(k)) return null;
  const mods = [e.ctrlKey || e.metaKey ? "ctrl" : "", e.altKey ? "alt" : "", e.shiftKey ? "shift" : ""].filter(Boolean);
  // Shift changes the produced character for digits/punctuation; use the physical key for those.
  let key = k;
  if (e.shiftKey && /^(Digit|Key)/.test(e.code)) key = e.code.replace(/^(Digit|Key)/, "").toLowerCase();
  return [...mods, key].join("+");
}

export function resolveChord(def: HotkeyDef, overrides: Record<string, string>): string {
  return normalizeChord(overrides[def.id] ?? def.chord);
}

export function chordsFor(def: HotkeyDef, overrides: Record<string, string>): string[] {
  // A user override replaces every default chord for that action.
  return overrides[def.id] ? [normalizeChord(overrides[def.id])] : [def.chord, ...(def.alt ?? [])].map(normalizeChord);
}

export function buildMap(overrides: Record<string, string>): Map<string, string> {
  const m = new Map<string, string>();
  for (const d of HOTKEYS) for (const c of chordsFor(d, overrides)) if (!m.has(c)) m.set(c, d.id);
  return m;
}

/** Plain Ctrl+letter is owned by shells and agents (readline, vim, Claude Code...). */
export function isTerminalReserved(chord: string): boolean {
  return /^ctrl\+[a-z]$/.test(chord);
}

export function displayChord(chord: string): string[] {
  return normalizeChord(chord)
    .split("+")
    .map((p) => ({ ctrl: "Ctrl", alt: "Alt", shift: "Shift", up: "↑", down: "↓", left: "←", right: "→", escape: "Esc", enter: "↵", tab: "Tab", space: "Space" } as Record<string, string>)[p] ?? (p.length === 1 ? p.toUpperCase() : p[0].toUpperCase() + p.slice(1)));
}

export function conflicts(overrides: Record<string, string>): Record<string, string[]> {
  const seen = new Map<string, string[]>();
  for (const d of HOTKEYS) for (const c of chordsFor(d, overrides)) seen.set(c, [...(seen.get(c) ?? []), d.id]);
  const out: Record<string, string[]> = {};
  for (const [c, ids] of seen) if (ids.length > 1) out[c] = ids;
  return out;
}
