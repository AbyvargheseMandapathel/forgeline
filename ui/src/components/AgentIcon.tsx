import type { AgentPreset } from "@/types";

const GLYPH: Record<string, string> = { claude: "✺", codex: "◎", opencode: "◧", gemini: "✦", cursor: "▲", amp: "⚡", copilot: "◐", aider: "A" };

export function AgentIcon({ preset, size = 20 }: { preset?: Pick<AgentPreset, "id" | "color" | "name"> | null; size?: number }) {
  if (!preset) return <span className="agent-ico" style={{ width: size, height: size, background: "var(--bg-4)", color: "var(--fg-1)", fontSize: size * 0.55 }}>›_</span>;
  const g = GLYPH[preset.id] ?? preset.name.slice(0, 1).toUpperCase();
  return (
    <span className="agent-ico" style={{ width: size, height: size, fontSize: size * 0.58, background: `${preset.color}26`, color: preset.color, boxShadow: `inset 0 0 0 1px ${preset.color}40` }}>{g}</span>
  );
}
