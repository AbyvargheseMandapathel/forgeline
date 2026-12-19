import { getCurrentWindow } from "@tauri-apps/api/window";
import { useEffect } from "react";
import { ConfirmHost } from "@/components/Confirm";
import { MenuHost } from "@/components/Menu";
import { PromptHost } from "@/components/PromptHost";
import { Toasts } from "@/components/Toasts";
import { AddProjectDialog } from "@/features/dialogs/AddProjectDialog";
import { AutomationsDialog } from "@/features/dialogs/AutomationsDialog";
import { NewWorkspaceDialog } from "@/features/dialogs/NewWorkspaceDialog";
import { SettingsDialog } from "@/features/dialogs/SettingsDialog";
import { DeleteWorkspaceDialog, NewAgentDialog, ProjectSettingsDialog, RemoveProjectDialog, RenameWorkspaceDialog } from "@/features/dialogs/SmallDialogs";
import { Palette } from "@/features/palette/Palette";
import { RightPanel } from "@/features/panels/RightPanel";
import { Sidebar } from "@/features/sidebar/Sidebar";
import { WorkspaceView } from "@/features/workspace/WorkspaceView";
import { Home } from "@/features/shell/Home";
import { Titlebar } from "@/features/shell/Titlebar";
import { adoptCreated, openWorkspace } from "@/lib/actions";
import { runHotkey } from "@/lib/commands";
import { onTauri } from "@/lib/events";
import { buildMap, chordFromEvent, isTerminalReserved } from "@/lib/hotkeys";
import { api } from "@/lib/ipc";
import { playSound } from "@/lib/sound";
import { applyTheme } from "@/lib/theme";
import { useData } from "@/stores/data";
import { useGit } from "@/stores/git";
import { useLayouts } from "@/stores/layouts";
import { useStatus } from "@/stores/status";
import { toast, toastError, useToasts } from "@/stores/toasts";
import { useUi } from "@/stores/ui";
import type { AgentEvent, CreatedWorkspace, DetectedPort, ResourceSample, Settings } from "@/types";

export function App() {
  const ready = useData((s) => s.ready);
  const settings = useData((s) => s.settings);
  const dialog = useUi((s) => s.dialog);
  const overlay = useUi((s) => s.overlay);
  const activeId = useUi((s) => s.activeWorkspaceId);
  const sidebarOpen = useUi((s) => s.sidebarOpen);
  const rightPanel = useUi((s) => s.rightPanel);
  const wsExists = useData((s) => (activeId ? s.workspaces.some((w) => w.id === activeId) : false));

  // ---- boot ----
  useEffect(() => {
    void useData.getState().init().then(async () => {
      useStatus.getState().seed(await api.agentStatusSnapshot());
      const last = await api.kvGet("ui:lastWorkspace");
      const d = useData.getState();
      const pick = d.workspaces.find((w) => w.id === last) ?? null;
      if (pick) useUi.getState().select(pick.id, { history: false });
      const state = await api.kvGet("ui:panels");
      if (state) {
        try { const p = JSON.parse(state); useUi.setState({ sidebarOpen: p.sidebarOpen ?? true, rightPanel: p.rightPanel ?? "changes" }); } catch { /* ignore */ }
      }
    }).catch((e) => toastError("Failed to start", e));
  }, []);

  useEffect(() => {
    if (settings) applyTheme(settings.theme, settings.accent, settings.uiScale);
  }, [settings?.theme, settings?.accent, settings?.uiScale]); // eslint-disable-line react-hooks/exhaustive-deps

  // remember navigation + panel layout
  useEffect(() => {
    if (activeId) void api.kvSet("ui:lastWorkspace", activeId).catch(() => {});
  }, [activeId]);
  useEffect(() => {
    void api.kvSet("ui:panels", JSON.stringify({ sidebarOpen, rightPanel })).catch(() => {});
  }, [sidebarOpen, rightPanel]);

  // active workspace vanished (deleted elsewhere)
  useEffect(() => {
    if (ready && activeId && !wsExists) useUi.getState().select(null, { history: false });
  }, [ready, activeId, wsExists]);

  // ---- git status + file watching for the active workspace ----
  useEffect(() => {
    if (!activeId || !wsExists) return;
    void api.workspaceWatch([activeId]).catch(() => {});
    void useGit.getState().refresh(activeId);
    void useGit.getState().refreshPr(activeId);
  }, [activeId, wsExists]);

  useEffect(() => {
    if (!activeId || !settings?.git.autoFetch) return;
    const t = setInterval(() => { if (document.hasFocus()) void api.gitFetch(activeId).then(() => useGit.getState().refresh(activeId)).catch(() => {}); }, 5 * 60_000);
    return () => clearInterval(t);
  }, [activeId, settings?.git.autoFetch]);

  // ---- backend events ----
  useEffect(() => {
    const subs = [
      onTauri<AgentEvent>("agent:status", (e) => {
        useStatus.getState().apply(e);
        const s = useData.getState().settings;
        if ((e.status === "review" || e.status === "attention") && s?.notifications.enabled) {
          const wantSound = s.notifications.sound && (e.status === "review" ? s.notifications.onDone : s.notifications.onAttention);
          if (wantSound) playSound(s.notifications.soundName, e.status === "review" ? "done" : "attention");
          if (e.workspaceId !== useUi.getState().activeWorkspaceId || !document.hasFocus()) {
            const ws = useData.getState().workspaces.find((w) => w.id === e.workspaceId);
            if (ws) useToasts.getState().push({ kind: e.status === "attention" ? "warning" : "success", title: e.status === "attention" ? `${ws.name} needs you` : `${ws.name} is ready`, message: e.message ?? undefined, action: { label: "Open", run: () => openWorkspace(ws.id) } });
          }
        }
      }),
      onTauri("workspaces:changed", () => void useData.getState().refreshWorkspaces()),
      onTauri<{ id: string; code: number | null }>("terminal:exit", (e) => { useLayouts.getState().markExited(e.id, e.code); useStatus.getState().apply({ paneId: e.id, workspaceId: "", status: "idle", agent: null, message: null, at: Date.now() }); }),
      onTauri<{ workspaceId: string }>("fs:changed", (e) => { void useGit.getState().refresh(e.workspaceId); }),
      onTauri<DetectedPort[]>("ports:update", (p) => useStatus.getState().setPorts(p)),
      onTauri<ResourceSample[]>("resources:update", (r) => useStatus.getState().setResources(r)),
      onTauri<Settings>("settings:changed", (s) => useData.getState().setSettingsLocal(s)),
      onTauri<{ kind: "info" | "success" | "error" | "warning"; title: string; message?: string }>("toast", (t) => useToasts.getState().push(t)),
      onTauri<{ id: string; terminals?: CreatedWorkspace["terminals"] }>("ui:open-workspace", async (p) => {
        await useData.getState().refreshWorkspaces();
        const ws = useData.getState().workspaces.find((w) => w.id === p.id);
        if (!ws) return;
        if (p.terminals?.length) await adoptCreated({ workspace: ws, terminals: p.terminals, warnings: [] });
        else openWorkspace(ws.id);
      }),
    ];
    return () => void subs.forEach((s) => void s.then((u) => u()));
  }, []);

  // ---- hotkeys ----
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const chord = chordFromEvent(e);
      if (!chord) return;
      const map = buildMap(useData.getState().settings?.hotkeys ?? {});
      const id = map.get(chord);
      if (!id) return;
      const t = e.target as HTMLElement | null;
      const inTerminal = !!t?.closest?.(".xterm");
      const inField = !!t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable) && !inTerminal;
      if (inTerminal && isTerminalReserved(chord)) return;
      if (inField && isTerminalReserved(chord) && id !== "palette" && id !== "quickOpen") return;
      if (document.querySelector(".dialog") && id !== "palette") return;
      if (runHotkey(id)) {
        e.preventDefault();
        e.stopPropagation();
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, []);

  // block the webview's own context menu / reload / zoom shortcuts
  useEffect(() => {
    const ctx = (e: MouseEvent) => { if (!(e.target as HTMLElement).closest("input, textarea, .selectable")) e.preventDefault(); };
    const keys = (e: KeyboardEvent) => { if (e.key === "F5" || (e.ctrlKey && e.key.toLowerCase() === "r" && !e.shiftKey) || (e.ctrlKey && ["+", "-", "=", "0"].includes(e.key) && !e.shiftKey && !e.altKey && !(e.target as HTMLElement)?.closest?.(".xterm"))) e.preventDefault(); };
    window.addEventListener("contextmenu", ctx);
    window.addEventListener("keydown", keys);
    return () => { window.removeEventListener("contextmenu", ctx); window.removeEventListener("keydown", keys); };
  }, []);

  useEffect(() => { void getCurrentWindow().show(); }, []);

  if (!ready || !settings) return <div className="boot"><span className="spinner lg" /></div>;

  return (
    <div className="app">
      <Titlebar />
      <div className="body">
        {sidebarOpen && <Sidebar />}
        <main className="main">{activeId && wsExists ? <WorkspaceView key={activeId} workspaceId={activeId} /> : <Home />}</main>
        {rightPanel && activeId && wsExists && <RightPanel />}
      </div>
      {overlay && <Palette key={overlay} mode={overlay} />}
      {dialog?.type === "newWorkspace" && <NewWorkspaceDialog projectId={dialog.projectId} prompt={dialog.prompt} />}
      {dialog?.type === "addProject" && <AddProjectDialog />}
      {dialog?.type === "settings" && <SettingsDialog section={dialog.section} />}
      {dialog?.type === "renameWorkspace" && <RenameWorkspaceDialog id={dialog.id} />}
      {dialog?.type === "deleteWorkspace" && <DeleteWorkspaceDialog id={dialog.id} />}
      {dialog?.type === "removeProject" && <RemoveProjectDialog id={dialog.id} />}
      {dialog?.type === "projectSettings" && <ProjectSettingsDialog id={dialog.id} />}
      {dialog?.type === "newAgent" && <NewAgentDialog workspaceId={dialog.workspaceId} />}
      {dialog?.type === "automations" && <AutomationsDialog />}
      <ConfirmHost />
      <PromptHost />
      <MenuHost />
      <Toasts />
    </div>
  );
}

export { toast };
