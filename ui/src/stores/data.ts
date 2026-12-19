import { create } from "zustand";
import { api } from "@/lib/ipc";
import type { AgentPreset, AppInfo, GhStatus, Installed, Project, Settings, ShellInfo, Workspace } from "@/types";

interface DataState {
  ready: boolean;
  projects: Project[];
  workspaces: Workspace[];
  archived: Workspace[];
  presets: AgentPreset[];
  installed: Record<string, Installed>;
  shells: ShellInfo[];
  settings: Settings | null;
  appInfo: AppInfo | null;
  gh: GhStatus | null;
  missing: Set<string>;
  init: () => Promise<void>;
  refreshWorkspaces: () => Promise<void>;
  refreshPresets: () => Promise<void>;
  refreshInstalled: () => Promise<void>;
  patchSettings: (patch: Partial<Settings> | ((s: Settings) => Settings)) => Promise<void>;
  setSettingsLocal: (s: Settings) => void;
}

export const useData = create<DataState>((set, get) => ({
  ready: false,
  projects: [],
  workspaces: [],
  archived: [],
  presets: [],
  installed: {},
  shells: [],
  settings: null,
  appInfo: null,
  gh: null,
  missing: new Set(),

  init: async () => {
    const [settings, projects, all, presets, shells] = await Promise.all([api.settingsGet(), api.projectList(), api.workspaceList(true), api.presetList(), api.shellList()]);
    set({
      settings,
      projects,
      workspaces: all.filter((w) => w.archivedAt === null),
      archived: all.filter((w) => w.archivedAt !== null),
      presets,
      shells,
      ready: true,
    });
    // Slower probes never block first paint.
    void api.appInfo().then((appInfo) => set({ appInfo }));
    void api.ghStatus().then((gh) => set({ gh })).catch(() => set({ gh: { installed: false, authenticated: false, user: null } }));
    void get().refreshInstalled();
    void api.workspaceMissing().then((m) => set({ missing: new Set(m) }));
  },

  refreshWorkspaces: async () => {
    const [projects, all, missing] = await Promise.all([api.projectList(), api.workspaceList(true), api.workspaceMissing()]);
    set({ projects, workspaces: all.filter((w) => w.archivedAt === null), archived: all.filter((w) => w.archivedAt !== null), missing: new Set(missing) });
  },

  refreshPresets: async () => set({ presets: await api.presetList() }),

  refreshInstalled: async () => {
    const list = await api.agentsInstalled();
    set({ installed: Object.fromEntries(list.map((i) => [i.id, i])) });
  },

  patchSettings: async (patch) => {
    const cur = get().settings;
    if (!cur) return;
    const next = typeof patch === "function" ? patch(cur) : { ...cur, ...patch };
    set({ settings: next });
    const saved = await api.settingsSet(next);
    set({ settings: saved });
  },

  setSettingsLocal: (s) => set({ settings: s }),
}));

export const selectProject = (id: string | null | undefined) => (s: DataState) => s.projects.find((p) => p.id === id) ?? null;
export const selectWorkspace = (id: string | null | undefined) => (s: DataState) => s.workspaces.find((w) => w.id === id) ?? s.archived.find((w) => w.id === id) ?? null;
