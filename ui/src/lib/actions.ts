// App-level operations shared by hotkeys, the palette, menus and buttons.
import { api, errorMessage } from "@/lib/ipc";
import * as L from "@/lib/layout";
import { useData } from "@/stores/data";
import { useLayouts } from "@/stores/layouts";
import { toast, toastError } from "@/stores/toasts";
import { confirmAction, useUi } from "@/stores/ui";
import type { CreateWorkspaceReq, CreatedWorkspace, DiffTarget, ReviewComment, Workspace } from "@/types";

export const activeWorkspace = (): Workspace | null => {
  const id = useUi.getState().activeWorkspaceId;
  const d = useData.getState();
  return d.workspaces.find((w) => w.id === id) ?? null;
};

export function openWorkspace(id: string) {
  useUi.getState().select(id);
  void api.workspaceTouch(id).catch(() => {});
}

/** Register a workspace the backend just created (and any terminals it spawned) in the UI. */
export async function adoptCreated(c: CreatedWorkspace) {
  await useData.getState().refreshWorkspaces();
  const lay = useLayouts.getState();
  await lay.load(c.workspace.id);
  for (const t of c.terminals) {
    useLayouts.setState((s) => ({ terminals: { ...s.terminals, [t.id]: t } }));
    lay.openPane(c.workspace.id, { title: t.title, content: { kind: "terminal", terminalId: t.id } }, { split: "row" });
  }
  openWorkspace(c.workspace.id);
  c.warnings.forEach((w) => toast.warning("Heads up", w));
}

export async function createWorkspace(req: CreateWorkspaceReq): Promise<Workspace | null> {
  try {
    const c = await api.workspaceCreate(req);
    await adoptCreated(c);
    return c.workspace;
  } catch (e) {
    toastError("Couldn't create workspace", e);
    return null;
  }
}

export async function newTerminal(split?: L.Dir, opts?: { shellId?: string }) {
  const ws = activeWorkspace();
  if (!ws) return toast.info("Select a workspace first");
  try {
    await useLayouts.getState().spawn({ workspaceId: ws.id, shellId: opts?.shellId }, { split });
  } catch (e) {
    toastError("Couldn't open terminal", e);
  }
}

export async function newAgent(agentId?: string, prompt?: string, workspaceId?: string, split?: L.Dir) {
  const ws = workspaceId ? useData.getState().workspaces.find((w) => w.id === workspaceId) : activeWorkspace();
  if (!ws) return toast.info("Select a workspace first");
  const id = agentId ?? useData.getState().settings?.defaultAgent ?? "claude";
  const installed = useData.getState().installed[id];
  if (installed && !installed.installed) {
    const p = useData.getState().presets.find((x) => x.id === id);
    toast.warning(`${p?.name ?? id} isn't on your PATH`, `Install it, or edit the command in Settings → Agents. Launching anyway.`);
  }
  try {
    await useLayouts.getState().spawn({ workspaceId: ws.id, agentId: id, prompt }, { split });
  } catch (e) {
    toastError("Couldn't start agent", e);
  }
}

export function splitActive(dir: L.Dir) {
  const ws = activeWorkspace();
  if (!ws) return;
  const tab = useLayouts.getState().activeTab(ws.id);
  const pane = tab && L.findPane(tab.root, tab.activePaneId ?? "");
  if (pane?.content.kind === "terminal") void newTerminal(dir);
  else void newTerminal(dir);
}

export async function closeActivePane() {
  const ws = activeWorkspace();
  if (!ws) return;
  const tab = useLayouts.getState().activeTab(ws.id);
  if (tab?.activePaneId) await useLayouts.getState().closePane(ws.id, tab.activePaneId);
}

export function openFile(path: string, line?: number, workspaceId?: string) {
  const ws = workspaceId ?? activeWorkspace()?.id;
  if (!ws) return;
  useLayouts.getState().openPane(ws, { title: path.split("/").pop() ?? path, content: { kind: "file", path, line } }, { reuse: true, split: "row" });
}

export function openDiff(path: string, target: DiffTarget, untracked: boolean, workspaceId?: string) {
  const ws = workspaceId ?? activeWorkspace()?.id;
  if (!ws) return;
  useLayouts.getState().openPane(ws, { title: `Δ ${path.split("/").pop() ?? path}`, content: { kind: "diff", path, target, untracked } }, { reuse: true, split: "row" });
}

export function openBrowser(url = "") {
  const ws = activeWorkspace();
  if (!ws) return;
  useLayouts.getState().openPane(ws.id, { title: "Browser", content: { kind: "browser", url } }, { split: "row" });
}

/** Terminal that most recently looked like an agent in this workspace (focused first). */
export function targetTerminal(workspaceId: string): string | null {
  const lay = useLayouts.getState();
  const tab = lay.activeTab(workspaceId);
  const focused = tab && L.findPane(tab.root, tab.activePaneId ?? "");
  if (focused?.content.kind === "terminal") return focused.content.terminalId;
  const live = Object.values(lay.terminals).filter((t) => t.workspaceId === workspaceId && t.alive);
  const agent = live.filter((t) => t.agentId).sort((a, b) => b.createdAt - a.createdAt)[0];
  return (agent ?? live.sort((a, b) => b.createdAt - a.createdAt)[0])?.id ?? null;
}

/** Paste text into a terminal as one bracketed paste (agents treat it as a single message). */
export async function sendToTerminal(terminalId: string, text: string, submit = false) {
  await api.terminalWrite(terminalId, `\x1b[200~${text.replace(/\r\n/g, "\n")}\x1b[201~`);
  if (submit) {
    await new Promise((r) => setTimeout(r, 150));
    await api.terminalWrite(terminalId, "\r");
  }
}

export function commentsToPrompt(comments: ReviewComment[]): string {
  const open = comments.filter((c) => !c.resolved);
  const byFile = new Map<string, ReviewComment[]>();
  for (const c of open) byFile.set(c.file, [...(byFile.get(c.file) ?? []), c]);
  const parts = ["Please address these review comments:", ""];
  for (const [file, list] of byFile) {
    parts.push(`${file}`);
    for (const c of list.sort((a, b) => a.line - b.line)) parts.push(`  - line ${c.line}${c.side === "old" ? " (before)" : ""}: ${c.text}`);
    parts.push("");
  }
  return parts.join("\n").trim();
}

export async function sendReviewToAgent(workspaceId: string, comments: ReviewComment[]): Promise<boolean> {
  const t = targetTerminal(workspaceId);
  if (!t) {
    toast.info("No terminal to send to", "Start an agent in this workspace first.");
    return false;
  }
  try {
    await sendToTerminal(t, commentsToPrompt(comments), false);
    useLayouts.getState().focusPane(workspaceId, useLayouts.getState().paneForTerminal(t)?.paneId ?? "");
    toast.success("Sent to agent", "Review it in the terminal and press Enter.");
    return true;
  } catch (e) {
    toastError("Couldn't send to terminal", e);
    return false;
  }
}

export async function removeWorkspaceFlow(ws: Workspace) {
  useUi.getState().openDialog({ type: "deleteWorkspace", id: ws.id });
}

export async function archiveWorkspace(ws: Workspace, archived: boolean) {
  try {
    await api.workspaceArchive(ws.id, archived);
    await useData.getState().refreshWorkspaces();
    if (archived && useUi.getState().activeWorkspaceId === ws.id) useUi.getState().select(null, { history: false });
    toast.success(archived ? "Workspace archived" : "Workspace restored", ws.name);
  } catch (e) {
    toastError("Couldn't update workspace", e);
  }
}

export async function pinWorkspace(ws: Workspace) {
  try {
    await api.workspaceUpdate({ ...ws, pinned: !ws.pinned });
    await useData.getState().refreshWorkspaces();
  } catch (e) {
    toastError("Couldn't pin", e);
  }
}

export async function copyText(text: string, label = "Copied") {
  try {
    await navigator.clipboard.writeText(text);
    toast.success(label);
  } catch (e) {
    toast.error("Copy failed", errorMessage(e));
  }
}

export async function askConfirm(title: string, message?: string, danger = false, confirmLabel = "Confirm") {
  return confirmAction({ title, message, danger, confirmLabel });
}

export function cycleWorkspace(delta: 1 | -1) {
  const { workspaces, projects } = useData.getState();
  const order = projects.flatMap((p) => workspaces.filter((w) => w.projectId === p.id));
  if (!order.length) return;
  const cur = order.findIndex((w) => w.id === useUi.getState().activeWorkspaceId);
  openWorkspace(order[(cur + delta + order.length) % order.length].id);
}

export function jumpToWorkspace(n: number) {
  const { workspaces, projects } = useData.getState();
  const order = projects.flatMap((p) => workspaces.filter((w) => w.projectId === p.id));
  const w = order[n - 1];
  if (w) openWorkspace(w.id);
}
