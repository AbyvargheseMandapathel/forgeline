import { create } from "zustand";

export type RightPanel = "changes" | "files" | "pr" | "ports" | "history" | null;

export type Dialog =
  | { type: "newWorkspace"; projectId?: string; prompt?: string }
  | { type: "addProject" }
  | { type: "settings"; section?: string }
  | { type: "renameWorkspace"; id: string }
  | { type: "deleteWorkspace"; id: string }
  | { type: "removeProject"; id: string }
  | { type: "projectSettings"; id: string }
  | { type: "automations" }
  | { type: "shortcuts" }
  | { type: "newAgent"; workspaceId: string }
  | null;

export type Overlay = "commands" | "files" | null;

interface Confirm {
  title: string;
  message?: string;
  confirmLabel?: string;
  danger?: boolean;
  resolve: (ok: boolean) => void;
}

interface PromptReq {
  title: string;
  label?: string;
  initial?: string;
  placeholder?: string;
  confirmLabel?: string;
  multiline?: boolean;
  resolve: (v: string | null) => void;
}

interface UiState {
  activeWorkspaceId: string | null;
  back: string[];
  forward: string[];
  sidebarOpen: boolean;
  rightPanel: RightPanel;
  overlay: Overlay;
  dialog: Dialog;
  confirmState: Confirm | null;
  promptState: PromptReq | null;
  sidebarFilter: string;
  zen: boolean;
  zoomPane: string | null;

  select: (id: string | null, opts?: { history?: boolean }) => void;
  goBack: () => void;
  goForward: () => void;
  toggleSidebar: () => void;
  setRight: (p: RightPanel) => void;
  toggleRight: (p?: Exclude<RightPanel, null>) => void;
  setOverlay: (o: Overlay) => void;
  openDialog: (d: Dialog) => void;
  closeDialog: () => void;
  setFilter: (f: string) => void;
  toggleZen: () => void;
  confirm: (c: Omit<Confirm, "resolve">) => Promise<boolean>;
  resolveConfirm: (ok: boolean) => void;
  prompt: (p: Omit<PromptReq, "resolve">) => Promise<string | null>;
  resolvePrompt: (v: string | null) => void;
}

export const useUi = create<UiState>((set, get) => ({
  activeWorkspaceId: null,
  back: [],
  forward: [],
  sidebarOpen: true,
  rightPanel: "changes",
  overlay: null,
  dialog: null,
  confirmState: null,
  promptState: null,
  sidebarFilter: "",
  zen: false,
  zoomPane: null,

  select: (id, opts) =>
    set((s) => {
      if (id === s.activeWorkspaceId) return s;
      const record = opts?.history !== false && s.activeWorkspaceId;
      return { activeWorkspaceId: id, back: record ? [...s.back.slice(-49), s.activeWorkspaceId!] : s.back, forward: record ? [] : s.forward };
    }),
  goBack: () => {
    const { back, activeWorkspaceId, forward } = get();
    const prev = back[back.length - 1];
    if (!prev) return;
    set({ back: back.slice(0, -1), forward: activeWorkspaceId ? [activeWorkspaceId, ...forward] : forward, activeWorkspaceId: prev });
  },
  goForward: () => {
    const { back, activeWorkspaceId, forward } = get();
    const next = forward[0];
    if (!next) return;
    set({ forward: forward.slice(1), back: activeWorkspaceId ? [...back, activeWorkspaceId] : back, activeWorkspaceId: next });
  },
  toggleSidebar: () => set((s) => ({ sidebarOpen: !s.sidebarOpen })),
  setRight: (rightPanel) => set({ rightPanel }),
  toggleRight: (p) =>
    set((s) => {
      if (!p) return { rightPanel: s.rightPanel ? null : "changes" };
      return { rightPanel: s.rightPanel === p ? null : p };
    }),
  setOverlay: (overlay) => set({ overlay }),
  openDialog: (dialog) => set({ dialog, overlay: null }),
  closeDialog: () => set({ dialog: null }),
  setFilter: (sidebarFilter) => set({ sidebarFilter }),
  toggleZen: () => set((s) => ({ zen: !s.zen })),
  confirm: (c) =>
    new Promise<boolean>((resolve) => {
      get().confirmState?.resolve(false);
      set({ confirmState: { ...c, resolve } });
    }),
  prompt: (p) =>
    new Promise<string | null>((resolve) => {
      get().promptState?.resolve(null);
      set({ promptState: { ...p, resolve } });
    }),
  resolvePrompt: (v) => {
    const p = get().promptState;
    set({ promptState: null });
    p?.resolve(v);
  },
  resolveConfirm: (ok) => {
    const c = get().confirmState;
    set({ confirmState: null });
    c?.resolve(ok);
  },
}));

export const confirmAction = (c: Omit<Confirm, "resolve">) => useUi.getState().confirm(c);

export const promptInput = (p: Omit<PromptReq, "resolve">) => useUi.getState().prompt(p);
