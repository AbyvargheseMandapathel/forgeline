import { Logo } from "@/components/Logo";
import clsx from "clsx";
import { Bell, Bot, Check, GitBranch, Info, Keyboard, Palette, Plus, SquareTerminal, Trash2, Settings as Cog, RotateCcw } from "lucide-react";
import { openUrl } from "@tauri-apps/plugin-opener";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { AgentIcon } from "@/components/AgentIcon";
import { Dialog } from "@/components/Dialog";
import { Kbd } from "@/components/Kbd";
import { Switch } from "@/components/Switch";
import { chordFromEvent, conflicts, HOTKEYS, normalizeChord, resolveChord, chordsFor } from "@/lib/hotkeys";
import { api } from "@/lib/ipc";
import { playSound, SOUNDS } from "@/lib/sound";
import { ACCENTS, THEMES } from "@/lib/theme";
import { useData } from "@/stores/data";
import { toast, toastError } from "@/stores/toasts";
import { askConfirm } from "@/lib/actions";
import { useUi } from "@/stores/ui";
import type { AgentPreset, Settings } from "@/types";

const SECTIONS = [
  { id: "general", label: "General", icon: Cog },
  { id: "appearance", label: "Appearance", icon: Palette },
  { id: "terminal", label: "Terminal", icon: SquareTerminal },
  { id: "agents", label: "Agents", icon: Bot },
  { id: "git", label: "Git & workspaces", icon: GitBranch },
  { id: "notifications", label: "Notifications", icon: Bell },
  { id: "shortcuts", label: "Shortcuts", icon: Keyboard },
  { id: "about", label: "About", icon: Info },
] as const;

function Row({ title, hint, children }: { title: string; hint?: ReactNode; children: ReactNode }) {
  return (
    <div className="set-row">
      <div className="grow"><div className="set-title">{title}</div>{hint && <div className="hint">{hint}</div>}</div>
      <div className="set-ctl">{children}</div>
    </div>
  );
}

export function SettingsDialog({ section: initial }: { section?: string }) {
  const [section, setSection] = useState<string>(initial ?? "general");
  const settings = useData((s) => s.settings)!;
  const patch = useData((s) => s.patchSettings);
  const close = useUi.getState().closeDialog;
  const set = (p: Partial<Settings>) => void patch(p).catch((e) => toastError("Couldn't save settings", e));
  const nested = <K extends "terminal" | "git" | "notifications">(k: K, p: Partial<Settings[K]>) => set({ [k]: { ...settings[k], ...p } } as Partial<Settings>);

  return (
    <Dialog size="xl" title="Settings" onClose={close} className="settings">
      <div className="settings-layout">
        <nav className="settings-nav">
          {SECTIONS.map((s) => <button key={s.id} className={clsx(section === s.id && "on")} onClick={() => setSection(s.id)}><s.icon size={15} />{s.label}</button>)}
        </nav>
        <div className="settings-pane">
          {section === "general" && <General settings={settings} set={set} />}
          {section === "appearance" && <Appearance settings={settings} set={set} />}
          {section === "terminal" && <TerminalSection settings={settings} nested={nested} />}
          {section === "agents" && <Agents settings={settings} />}
          {section === "git" && <Git settings={settings} nested={nested} />}
          {section === "notifications" && <Notifications settings={settings} nested={nested} />}
          {section === "shortcuts" && <Shortcuts settings={settings} set={set} />}
          {section === "about" && <About />}
        </div>
      </div>
    </Dialog>
  );
}

type SP = { settings: Settings; set: (p: Partial<Settings>) => void };
type NP = { settings: Settings; nested: <K extends "terminal" | "git" | "notifications">(k: K, p: Partial<Settings[K]>) => void };

function General({ settings, set }: SP) {
  const shells = useData((s) => s.shells);
  const presets = useData((s) => s.presets);
  return (
    <>
      <h3>General</h3>
      <Row title="Default shell" hint="Used for new terminals and agent sessions."><select className="select" value={settings.defaultShell} onChange={(e) => set({ defaultShell: e.target.value })}><option value="auto">Auto-detect</option>{shells.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></Row>
      <Row title="Default agent" hint="Used by “New agent session” and the new-workspace dialog."><select className="select" value={settings.defaultAgent} onChange={(e) => set({ defaultAgent: e.target.value })}>{presets.filter((p) => p.enabled).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></Row>
      <Row title="External editor command" hint={<>Command for “Open in editor”, e.g. <span className="mono">code</span>, <span className="mono">cursor</span>, <span className="mono">notepad++</span>.</>}><input className="input mono" style={{ width: 180 }} value={settings.openInEditor} onChange={(e) => set({ openInEditor: e.target.value })} /></Row>
      <Row title="Confirm before deleting" hint="Ask before destructive actions."><Switch checked={settings.confirmBeforeDelete} onChange={(v) => set({ confirmBeforeDelete: v })} /></Row>
      <Row title="Keep running in the tray" hint="Closing the window hides Forgeline so agents keep working."><Switch checked={settings.minimizeToTray} onChange={(v) => set({ minimizeToTray: v })} /></Row>
      <Row title="Launch at login"><Switch checked={settings.launchAtLogin} onChange={(v) => set({ launchAtLogin: v })} /></Row>
    </>
  );
}

function Appearance({ settings, set }: SP) {
  return (
    <>
      <h3>Appearance</h3>
      <div className="theme-grid">
        {THEMES.map((t) => (
          <button key={t.id} className={clsx("theme-card", settings.theme === t.id && "on")} onClick={() => set({ theme: t.id })}>
            <div className="theme-prev" style={{ background: t.swatch[0] }}><div style={{ background: t.swatch[1] }} /><div style={{ background: t.swatch[1] }} /><i style={{ background: t.swatch[2] }} /></div>
            <span>{t.name}</span>{settings.theme === t.id && <Check size={13} />}
          </button>
        ))}
      </div>
      <Row title="Accent color"><div className="row" style={{ gap: 6 }}>{ACCENTS.map((c) => <button key={c} className={clsx("swatch", settings.accent === c && "on")} style={{ background: c }} onClick={() => set({ accent: c })} aria-label={c} />)}
        <input type="color" value={settings.accent} onChange={(e) => set({ accent: e.target.value })} className="color-in" /></div></Row>
      <Row title="Interface scale" hint={`${Math.round(settings.uiScale * 100)}%`}><input type="range" min={0.8} max={1.4} step={0.05} value={settings.uiScale} onChange={(e) => set({ uiScale: Number(e.target.value) })} /></Row>
    </>
  );
}

function TerminalSection({ settings, nested }: NP) {
  const t = settings.terminal;
  return (
    <>
      <h3>Terminal</h3>
      <Row title="Font family"><input className="input mono" style={{ width: 300 }} value={t.fontFamily} onChange={(e) => nested("terminal", { fontFamily: e.target.value })} /></Row>
      <Row title="Font size"><input className="input" type="number" min={9} max={28} style={{ width: 80 }} value={t.fontSize} onChange={(e) => nested("terminal", { fontSize: Math.min(28, Math.max(9, Number(e.target.value) || 13)) })} /></Row>
      <Row title="Line height"><input className="input" type="number" step={0.05} min={1} max={2} style={{ width: 80 }} value={t.lineHeight} onChange={(e) => nested("terminal", { lineHeight: Math.min(2, Math.max(1, Number(e.target.value) || 1.2)) })} /></Row>
      <Row title="Cursor"><div className="seg">{(["bar", "block", "underline"] as const).map((c) => <button key={c} className={t.cursorStyle === c ? "on" : ""} onClick={() => nested("terminal", { cursorStyle: c })}>{c}</button>)}</div></Row>
      <Row title="Cursor blink"><Switch checked={t.cursorBlink} onChange={(v) => nested("terminal", { cursorBlink: v })} /></Row>
      <Row title="Scrollback lines"><input className="input" type="number" step={1000} min={1000} max={200000} style={{ width: 110 }} value={t.scrollback} onChange={(e) => nested("terminal", { scrollback: Math.min(200000, Math.max(1000, Number(e.target.value) || 10000)) })} /></Row>
      <Row title="GPU rendering" hint="WebGL renderer. Applies to newly opened terminals."><Switch checked={t.gpu} onChange={(v) => nested("terminal", { gpu: v })} /></Row>
    </>
  );
}

function blank(): AgentPreset {
  return { id: "", name: "", command: "", args: "", promptMode: "arg", promptFlag: "", icon: "custom", color: "#ff7a2f", builtin: false, enabled: true, hook: "none", env: {} };
}

function Agents({ settings }: Pick<SP, "settings">) {
  const presets = useData((s) => s.presets);
  const installed = useData((s) => s.installed);
  const [edit, setEdit] = useState<AgentPreset | null>(null);
  const save = async (p: AgentPreset) => {
    try {
      const id = p.id || p.name.trim().toLowerCase().replace(/[^a-z0-9]+/g, "-") || `agent-${Date.now()}`;
      await api.presetUpsert({ ...p, id });
      await useData.getState().refreshPresets();
      void useData.getState().refreshInstalled();
      setEdit(null);
    } catch (e) { toastError("Couldn't save agent", e); }
  };
  return (
    <>
      <div className="row"><h3 className="grow">Agents</h3><button className="btn sm" onClick={() => setEdit(blank())}><Plus size={13} /> Custom agent</button></div>
      <div className="hint">Any CLI that runs in a terminal works. Claude Code and Codex also report status through hooks; others use terminal activity.</div>
      {presets.map((p) => (
        <div key={p.id} className="agent-row">
          <AgentIcon preset={p} size={28} />
          <div className="grow">
            <div style={{ fontWeight: 600 }}>{p.name} {settings.defaultAgent === p.id && <span className="badge accent">default</span>} {installed[p.id]?.installed === false && <span className="badge warn">not installed</span>}</div>
            <div className="mono muted" style={{ fontSize: 11.5 }}>{p.command}{p.args && ` ${p.args}`}</div>
          </div>
          <Switch checked={p.enabled} onChange={async (v) => { await api.presetUpsert({ ...p, enabled: v }); await useData.getState().refreshPresets(); }} label={`Enable ${p.name}`} />
          <button className="btn sm" onClick={() => setEdit(p)}>Edit</button>
          {!p.builtin && <button className="iconbtn" onClick={async () => { if (await askConfirm(`Delete ${p.name}?`, undefined, true, "Delete")) { await api.presetDelete(p.id); await useData.getState().refreshPresets(); } }}><Trash2 size={14} /></button>}
        </div>
      ))}
      {edit && <PresetEditor preset={edit} onClose={() => setEdit(null)} onSave={save} />}
    </>
  );
}

function PresetEditor({ preset, onClose, onSave }: { preset: AgentPreset; onClose: () => void; onSave: (p: AgentPreset) => void }) {
  const [p, setP] = useState(preset);
  const [env, setEnv] = useState(Object.entries(preset.env).map(([k, v]) => `${k}=${v}`).join("\n"));
  const submit = () => {
    const e: Record<string, string> = {};
    env.split("\n").forEach((l) => { const i = l.indexOf("="); if (i > 0) e[l.slice(0, i).trim()] = l.slice(i + 1).trim(); });
    onSave({ ...p, env: e });
  };
  return (
    <div className="subdialog card col" style={{ gap: 10 }}>
      <div className="grid2">
        <div className="field"><label>Name</label><input className="input" value={p.name} onChange={(e) => setP({ ...p, name: e.target.value })} /></div>
        <div className="field"><label>Command</label><input className="input mono" value={p.command} onChange={(e) => setP({ ...p, command: e.target.value })} placeholder="my-agent" /></div>
        <div className="field"><label>Extra arguments</label><input className="input mono" value={p.args} onChange={(e) => setP({ ...p, args: e.target.value })} placeholder="--model opus" /></div>
        <div className="field"><label>Color</label><input type="color" className="color-in wide" value={p.color} onChange={(e) => setP({ ...p, color: e.target.value })} /></div>
        <div className="field"><label>Prompt delivery</label>
          <select className="select" value={p.promptMode} onChange={(e) => setP({ ...p, promptMode: e.target.value as AgentPreset["promptMode"] })}>
            <option value="arg">Command-line argument</option><option value="stdin">Type after startup</option><option value="none">Not supported</option></select></div>
        <div className="field"><label>Prompt flag</label><input className="input mono" value={p.promptFlag} disabled={p.promptMode !== "arg"} onChange={(e) => setP({ ...p, promptFlag: e.target.value })} placeholder="(positional)" /></div>
        <div className="field"><label>Status hooks</label>
          <select className="select" value={p.hook} onChange={(e) => setP({ ...p, hook: e.target.value as AgentPreset["hook"] })}>
            <option value="none">None (detect from activity)</option><option value="claude">Claude Code hooks</option><option value="codex">Codex notify</option></select></div>
      </div>
      <div className="field"><label>Environment variables <span className="muted">(KEY=value per line)</span></label><textarea className="textarea mono" rows={3} value={env} onChange={(e) => setEnv(e.target.value)} /></div>
      <div className="row" style={{ justifyContent: "flex-end" }}><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={!p.name.trim() || !p.command.trim()} onClick={submit}>Save agent</button></div>
    </div>
  );
}

function Git({ settings, nested }: NP) {
  const g = settings.git;
  return (
    <>
      <h3>Git & workspaces</h3>
      <Row title="Branch prefix" hint="Prepended to branch names of new workspaces."><input className="input mono" style={{ width: 160 }} value={g.branchPrefix} onChange={(e) => nested("git", { branchPrefix: e.target.value })} /></Row>
      <Row title="Run setup scripts" hint={<>Run <span className="mono">setup</span> commands from <span className="mono">.forgeline/config.json</span> in new workspaces.</>}><Switch checked={g.runSetupScripts} onChange={(v) => nested("git", { runSetupScripts: v })} /></Row>
      <Row title="Copy .env files" hint="Copy gitignored .env files from the main checkout into new worktrees."><Switch checked={g.copyEnvFiles} onChange={(v) => nested("git", { copyEnvFiles: v })} /></Row>
      <Row title="Delete branch with workspace" hint="Default for the delete dialog."><Switch checked={g.deleteBranchOnRemove} onChange={(v) => nested("git", { deleteBranchOnRemove: v })} /></Row>
      <Row title="Auto-fetch" hint="Periodically fetch remotes for the active workspace."><Switch checked={g.autoFetch} onChange={(v) => nested("git", { autoFetch: v })} /></Row>
    </>
  );
}

function Notifications({ settings, nested }: NP) {
  const n = settings.notifications;
  return (
    <>
      <h3>Notifications</h3>
      <Row title="Desktop notifications"><Switch checked={n.enabled} onChange={(v) => nested("notifications", { enabled: v })} /></Row>
      <Row title="When an agent finishes"><Switch checked={n.onDone} onChange={(v) => nested("notifications", { onDone: v })} /></Row>
      <Row title="When an agent needs you" hint="Permission prompts and questions."><Switch checked={n.onAttention} onChange={(v) => nested("notifications", { onAttention: v })} /></Row>
      <Row title="Only when Forgeline isn't focused"><Switch checked={n.onlyWhenUnfocused} onChange={(v) => nested("notifications", { onlyWhenUnfocused: v })} /></Row>
      <Row title="Flash taskbar"><Switch checked={n.taskbarBadge} onChange={(v) => nested("notifications", { taskbarBadge: v })} /></Row>
      <Row title="Sound"><div className="row"><Switch checked={n.sound} onChange={(v) => nested("notifications", { sound: v })} />
        <select className="select" style={{ width: 110 }} value={n.soundName} onChange={(e) => { nested("notifications", { soundName: e.target.value }); playSound(e.target.value); }}>{SOUNDS.map((s) => <option key={s}>{s}</option>)}</select>
        <button className="btn sm" onClick={() => playSound(n.soundName)}>Test</button></div></Row>
    </>
  );
}

function Shortcuts({ settings, set }: SP) {
  const [rec, setRec] = useState<string | null>(null);
  const [filter, setFilter] = useState("");
  const dup = conflicts(settings.hotkeys);
  const recRef = useRef(rec);
  recRef.current = rec;
  useEffect(() => {
    if (!rec) return;
    const onKey = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.key === "Escape") return setRec(null);
      const c = chordFromEvent(e);
      if (!c || !/[a-z0-9\[\],.\-=;'/\\`]|f\d+|up|down|left|right|tab|enter|space/.test(c.split("+").pop()!)) return;
      set({ hotkeys: { ...settings.hotkeys, [rec]: normalizeChord(c) } });
      setRec(null);
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rec, settings.hotkeys]);
  const q = filter.toLowerCase();
  const cats = [...new Set(HOTKEYS.map((h) => h.category))];
  return (
    <>
      <div className="row"><h3 className="grow">Keyboard shortcuts</h3><input className="input" style={{ width: 200 }} placeholder="Filter…" value={filter} onChange={(e) => setFilter(e.target.value)} />
        <button className="btn sm" onClick={() => set({ hotkeys: {} })}><RotateCcw size={12} /> Reset all</button></div>
      <div className="hint">Click a shortcut to rebind it. Plain Ctrl+letter shortcuts are skipped while a terminal has focus so shells and agents keep them.</div>
      {cats.map((c) => {
        const items = HOTKEYS.filter((h) => h.category === c && (!q || h.label.toLowerCase().includes(q)));
        if (!items.length) return null;
        return (
          <div key={c} className="col" style={{ gap: 2 }}>
            <div className="menu-label" style={{ padding: "8px 0 4px" }}>{c}</div>
            {items.map((h) => {
              const chords = chordsFor(h, settings.hotkeys);
              const bad = chords.some((x) => dup[x]);
              return (
                <div key={h.id} className="set-row slim">
                  <span className="grow">{h.label}</span>
                  {bad && <span className="badge err">conflict</span>}
                  <button className={clsx("keybtn", rec === h.id && "rec")} onClick={() => setRec(h.id)}>
                    {rec === h.id ? "Press keys…" : <span className="row" style={{ gap: 6 }}>{chords.slice(0, 2).map((x, i) => <Kbd key={i} chord={x} />)}</span>}
                  </button>
                  {settings.hotkeys[h.id] && <button className="iconbtn sm" data-tip={`Reset (${resolveChord(h, {})})`} onClick={() => { const n = { ...settings.hotkeys }; delete n[h.id]; set({ hotkeys: n }); }}><RotateCcw size={12} /></button>}
                </div>
              );
            })}
          </div>
        );
      })}
    </>
  );
}

function About() {
  const info = useData((s) => s.appInfo);
  const gh = useData((s) => s.gh);
  return (
    <>
      <h3>About Forgeline for Windows</h3>
      <div className="card col" style={{ gap: 8 }}>
        <div className="row"><Logo className="logo big" size={44} /><div><div style={{ fontWeight: 700, fontSize: 15 }}>Forgeline</div><div className="muted">Version {info?.version ?? "…"} · Rust + Tauri + React</div></div></div>
        <div className="hint">Run many coding agents in parallel — each in its own git worktree, branch and terminal — and review their work in one place.</div>
      </div>
      <div className="card mono selectable" style={{ fontSize: 11.5, lineHeight: 1.7 }}>
        <div>git: {info?.gitVersion ?? <span className="error-text">not found</span>}</div>
        <div>gh: {info?.ghInstalled ? (gh?.authenticated ? `signed in${gh.user ? ` as ${gh.user}` : ""}` : "installed, not signed in") : "not installed"}</div>
        <div>data: {info?.dataDir}</div>
        <div>cli: {info?.cliPath} {info && !info.cliAvailable && <span className="error-text">(missing)</span>}</div>
        <div>control server: 127.0.0.1:{info?.controlPort}</div>
      </div>
      <div className="row"><button className="btn" onClick={() => void navigator.clipboard.writeText(`Forgeline ${info?.version}\n${info?.gitVersion}\n`).then(() => toast.success("Copied"))}>Copy diagnostics</button>
        <button className="btn ghost" onClick={() => void openUrl("https://github.com/ForgelineAI/Forgeline")}>Upstream project</button></div>
    </>
  );
}
