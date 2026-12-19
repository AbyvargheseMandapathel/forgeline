import { archiveWorkspace, closeActivePane, copyText, cycleWorkspace, jumpToWorkspace, newAgent, newTerminal, openBrowser, openWorkspace, pinWorkspace, splitActive } from "@/lib/actions";
import { api } from "@/lib/ipc";
import { useData } from "@/stores/data";
import { useLayouts } from "@/stores/layouts";
import { toastError } from "@/stores/toasts";
import { useUi, type RightPanel } from "@/stores/ui";
import { THEMES } from "@/lib/theme";

export interface Command {
  id: string;
  title: string;
  group: string;
  hotkey?: string;
  keywords?: string;
  run: () => void;
}

/** Everything the palette can do; each hotkey id maps to the same `run`. */
export function buildCommands(): Command[] {
  const ui = useUi.getState();
  const data = useData.getState();
  const ws = data.workspaces.find((w) => w.id === ui.activeWorkspaceId) ?? null;
  const lay = useLayouts.getState();
  const cmds: Command[] = [];
  const add = (c: Command) => cmds.push(c);
  const panel = (id: Exclude<RightPanel, null>, title: string, hotkey?: string) => add({ id: `panel.${id}`, title, group: "Panels", hotkey, run: () => useUi.getState().setRight(id) });

  add({ id: "newWorkspace", title: "New workspace…", group: "Workspace", hotkey: "newWorkspace", run: () => ui.openDialog({ type: "newWorkspace" }) });
  add({ id: "addProject", title: "Add project…", group: "Workspace", hotkey: "addProject", run: () => ui.openDialog({ type: "addProject" }) });
  add({ id: "prevWorkspace", title: "Previous workspace", group: "Workspace", hotkey: "prevWorkspace", run: () => cycleWorkspace(-1) });
  add({ id: "nextWorkspace", title: "Next workspace", group: "Workspace", hotkey: "nextWorkspace", run: () => cycleWorkspace(1) });
  add({ id: "automations", title: "Automations…", group: "Workspace", run: () => ui.openDialog({ type: "automations" }) });
  if (ws) {
    add({ id: "ws.rename", title: `Rename “${ws.name}”…`, group: "Workspace", run: () => ui.openDialog({ type: "renameWorkspace", id: ws.id }) });
    add({ id: "ws.pin", title: ws.pinned ? "Unpin workspace" : "Pin workspace", group: "Workspace", run: () => void pinWorkspace(ws) });
    add({ id: "ws.editor", title: "Open in external editor", group: "Workspace", hotkey: "openEditor", run: () => void api.openInEditor(ws.id).catch((e) => toastError("Couldn't open editor", e)) });
    add({ id: "ws.reveal", title: "Reveal in Explorer", group: "Workspace", run: () => void api.revealInExplorer(ws.id).catch((e) => toastError("Couldn't open Explorer", e)) });
    add({ id: "ws.copyPath", title: "Copy workspace path", group: "Workspace", run: () => void copyText(ws.path, "Path copied") });
    add({ id: "ws.copyBranch", title: "Copy branch name", group: "Workspace", run: () => void copyText(ws.branch, "Branch copied") });
    if (ws.kind === "worktree") {
      add({ id: "ws.archive", title: "Archive workspace", group: "Workspace", run: () => void archiveWorkspace(ws, true) });
      add({ id: "ws.delete", title: "Delete workspace…", group: "Workspace", run: () => ui.openDialog({ type: "deleteWorkspace", id: ws.id }) });
    }
    add({ id: "term.new", title: "New terminal", group: "Terminal", hotkey: "newTerminal", run: () => void newTerminal() });
    add({ id: "agent.new", title: "New agent session…", group: "Terminal", hotkey: "newAgent", run: () => ui.openDialog({ type: "newAgent", workspaceId: ws.id }) });
    for (const p of data.presets.filter((x) => x.enabled)) add({ id: `agent.${p.id}`, title: `Start ${p.name}`, group: "Agents", keywords: p.command, run: () => void newAgent(p.id) });
    add({ id: "split.right", title: "Split right", group: "Layout", hotkey: "splitRight", run: () => splitActive("row") });
    add({ id: "split.down", title: "Split down", group: "Layout", hotkey: "splitDown", run: () => splitActive("col") });
    add({ id: "pane.close", title: "Close pane", group: "Layout", hotkey: "closePane", run: () => void closeActivePane() });
    add({ id: "pane.next", title: "Focus next pane", group: "Layout", hotkey: "nextPane", run: () => lay.cyclePane(ws.id, 1) });
    add({ id: "pane.prev", title: "Focus previous pane", group: "Layout", hotkey: "prevPane", run: () => lay.cyclePane(ws.id, -1) });
    add({ id: "tab.new", title: "New tab", group: "Layout", hotkey: "newTab", run: () => lay.addTab(ws.id) });
    add({ id: "tab.close", title: "Close tab", group: "Layout", hotkey: "closeTab", run: () => { const t = lay.activeTab(ws.id); t && lay.closeTab(ws.id, t.id); } });
    add({ id: "browser", title: "Open browser pane", group: "Layout", hotkey: "openBrowser", run: () => openBrowser() });
    add({ id: "quickOpen", title: "Go to file…", group: "Navigation", hotkey: "quickOpen", run: () => useUi.getState().setOverlay("files") });
    panel("changes", "Show changes", "panelChanges");
    panel("files", "Show files", "panelFiles");
    panel("history", "Show history");
    panel("pr", "Show pull request", "panelPr");
    panel("ports", "Show ports", "panelPorts");
    add({ id: "git.refresh", title: "Refresh git status", group: "Git", run: () => void import("@/stores/git").then((m) => m.useGit.getState().refresh(ws.id)) });
    add({ id: "git.fetch", title: "Git: fetch", group: "Git", run: () => void api.gitFetch(ws.id).catch((e) => toastError("Fetch failed", e)) });
    add({ id: "git.push", title: "Git: push", group: "Git", run: () => void api.gitPush(ws.id).catch((e) => toastError("Push failed", e)) });
    add({ id: "git.pull", title: "Git: pull", group: "Git", run: () => void api.gitPull(ws.id).catch((e) => toastError("Pull failed", e)) });
  }
  add({ id: "sidebar", title: "Toggle sidebar", group: "Panels", hotkey: "toggleSidebar", run: () => useUi.getState().toggleSidebar() });
  add({ id: "right", title: "Toggle side panel", group: "Panels", hotkey: "toggleRight", run: () => useUi.getState().toggleRight() });
  add({ id: "settings", title: "Open settings", group: "General", hotkey: "settings", run: () => ui.openDialog({ type: "settings" }) });
  add({ id: "shortcuts", title: "Keyboard shortcuts", group: "General", run: () => ui.openDialog({ type: "settings", section: "shortcuts" }) });
  add({ id: "back", title: "Navigate back", group: "Navigation", hotkey: "back", run: () => useUi.getState().goBack() });
  add({ id: "forward", title: "Navigate forward", group: "Navigation", hotkey: "forward", run: () => useUi.getState().goForward() });
  for (const t of THEMES) add({ id: `theme.${t.id}`, title: `Theme: ${t.name}`, group: "Appearance", run: () => void useData.getState().patchSettings({ theme: t.id }) });
  add({ id: "quit", title: "Quit Forgeline", group: "General", run: () => void api.quitApp() });
  return cmds;
}

/** Hotkey id -> action, covering ids that aren't palette entries (jump-to-workspace, tab cycling). */
export function runHotkey(id: string): boolean {
  const ui = useUi.getState();
  const ws = ui.activeWorkspaceId;
  const lay = useLayouts.getState();
  const m = /^workspace(\d)$/.exec(id);
  if (m) return jumpToWorkspace(Number(m[1])), true;
  switch (id) {
    case "palette": ui.setOverlay(ui.overlay === "commands" ? null : "commands"); return true;
    case "nextTab": ws && lay.cycleTab(ws, 1); return !!ws;
    case "prevTab": ws && lay.cycleTab(ws, -1); return !!ws;
  }
  const c = buildCommands().find((x) => x.hotkey === id);
  if (!c) return false;
  c.run();
  return true;
}

export { openWorkspace };
