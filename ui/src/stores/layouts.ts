import { create } from "zustand";
import { api } from "@/lib/ipc";
import * as L from "@/lib/layout";
import type { SpawnReq, TerminalInfo } from "@/types";

export interface WsLayout {
  tabs: L.Tab[];
  activeTabId: string | null;
}

interface LayoutState {
  layouts: Record<string, WsLayout>;
  terminals: Record<string, TerminalInfo>;
  exited: Record<string, number | null>;
  loading: Record<string, boolean>;

  load: (wsId: string) => Promise<void>;
  syncTerminals: () => Promise<void>;
  markExited: (id: string, code: number | null) => void;
  forget: (wsId: string) => void;

  activeTab: (wsId: string) => L.Tab | null;
  addTab: (wsId: string, title?: string) => string;
  closeTab: (wsId: string, tabId: string) => void;
  setActiveTab: (wsId: string, tabId: string) => void;
  renameTab: (wsId: string, tabId: string, title: string) => void;
  cycleTab: (wsId: string, delta: 1 | -1) => void;

  openPane: (wsId: string, pane: Omit<L.Pane, "id">, opts?: { split?: L.Dir; tabId?: string; reuse?: boolean }) => string;
  closePane: (wsId: string, paneId: string) => Promise<void>;
  focusPane: (wsId: string, paneId: string) => void;
  cyclePane: (wsId: string, delta: 1 | -1) => void;
  resize: (wsId: string, tabId: string, splitId: string, sizes: number[]) => void;
  patchPane: (wsId: string, paneId: string, patch: Partial<L.Pane>) => void;
  spawn: (req: SpawnReq, opts?: { split?: L.Dir; newTab?: boolean }) => Promise<TerminalInfo>;
  paneForTerminal: (terminalId: string) => { wsId: string; tabId: string; paneId: string } | null;
}

const saveTimers: Record<string, ReturnType<typeof setTimeout>> = {};
function persist(wsId: string, layout: WsLayout) {
  clearTimeout(saveTimers[wsId]);
  saveTimers[wsId] = setTimeout(() => {
    void api.kvSet(`layout:${wsId}`, JSON.stringify(layout)).catch(() => {});
  }, 400);
}

const emptyLayout = (): WsLayout => ({ tabs: [], activeTabId: null });

export const useLayouts = create<LayoutState>((set, get) => {
  const update = (wsId: string, fn: (l: WsLayout) => WsLayout) => {
    const cur = get().layouts[wsId] ?? emptyLayout();
    const next = fn(cur);
    set((s) => ({ layouts: { ...s.layouts, [wsId]: next } }));
    persist(wsId, next);
  };

  const mapTab = (l: WsLayout, tabId: string, fn: (t: L.Tab) => L.Tab): WsLayout => ({ ...l, tabs: l.tabs.map((t) => (t.id === tabId ? fn(t) : t)) });

  return {
    layouts: {},
    terminals: {},
    exited: {},
    loading: {},

    load: async (wsId) => {
      if (get().layouts[wsId] || get().loading[wsId]) return;
      set((s) => ({ loading: { ...s.loading, [wsId]: true } }));
      try {
        const [raw, live] = await Promise.all([api.kvGet(`layout:${wsId}`), api.terminalList()]);
        const liveMap = Object.fromEntries(live.map((t) => [t.id, t]));
        let layout: WsLayout = emptyLayout();
        if (raw) {
          try {
            layout = JSON.parse(raw) as WsLayout;
          } catch {
            /* corrupt layout: start fresh */
          }
        }
        // Panes whose terminal didn't survive (app restart) come back as fresh shells.
        const respawn: { tab: L.Tab; pane: L.Pane }[] = [];
        for (const tab of layout.tabs) {
          for (const p of L.panes(tab.root)) {
            if (p.content.kind === "terminal" && !liveMap[p.content.terminalId]?.alive) respawn.push({ tab, pane: p });
          }
        }
        for (const { tab, pane } of respawn) {
          try {
            const info = await api.terminalSpawn({ workspaceId: wsId, title: pane.title });
            liveMap[info.id] = info;
            tab.root = L.updatePane(tab.root, pane.id, { content: { kind: "terminal", terminalId: info.id } });
          } catch {
            tab.root = L.removePane(tab.root, pane.id);
          }
        }
        layout.tabs = layout.tabs.filter((t) => t.root);
        for (const t of layout.tabs) if (!t.activePaneId || !L.findPane(t.root, t.activePaneId)) t.activePaneId = L.firstPane(t.root)?.id ?? null;
        if (!layout.tabs.find((t) => t.id === layout.activeTabId)) layout.activeTabId = layout.tabs[0]?.id ?? null;
        set((s) => ({ layouts: { ...s.layouts, [wsId]: layout }, terminals: { ...s.terminals, ...liveMap } }));
      } finally {
        set((s) => ({ loading: { ...s.loading, [wsId]: false } }));
      }
    },

    syncTerminals: async () => {
      const live = await api.terminalList();
      set((s) => ({ terminals: { ...s.terminals, ...Object.fromEntries(live.map((t) => [t.id, t])) } }));
    },

    markExited: (id, code) => set((s) => ({ exited: { ...s.exited, [id]: code } })),

    forget: (wsId) => {
      set((s) => {
        const layouts = { ...s.layouts };
        delete layouts[wsId];
        return { layouts };
      });
      void api.kvDelete(`layout:${wsId}`).catch(() => {});
    },

    activeTab: (wsId) => {
      const l = get().layouts[wsId];
      return l?.tabs.find((t) => t.id === l.activeTabId) ?? null;
    },

    addTab: (wsId, title = "Tab") => {
      const id = L.uid("t");
      update(wsId, (l) => ({ tabs: [...l.tabs, { id, title, root: null, activePaneId: null }], activeTabId: id }));
      return id;
    },

    closeTab: (wsId, tabId) => {
      const tab = get().layouts[wsId]?.tabs.find((t) => t.id === tabId);
      tab && L.panes(tab.root).forEach((p) => p.content.kind === "terminal" && void api.terminalKill(p.content.terminalId).catch(() => {}));
      update(wsId, (l) => {
        const idx = l.tabs.findIndex((t) => t.id === tabId);
        const tabs = l.tabs.filter((t) => t.id !== tabId);
        const activeTabId = l.activeTabId === tabId ? (tabs[Math.min(idx, tabs.length - 1)]?.id ?? null) : l.activeTabId;
        return { tabs, activeTabId };
      });
    },

    setActiveTab: (wsId, tabId) => update(wsId, (l) => ({ ...l, activeTabId: tabId })),
    renameTab: (wsId, tabId, title) => update(wsId, (l) => mapTab(l, tabId, (t) => ({ ...t, title }))),
    cycleTab: (wsId, delta) =>
      update(wsId, (l) => {
        if (l.tabs.length < 2) return l;
        const i = l.tabs.findIndex((t) => t.id === l.activeTabId);
        return { ...l, activeTabId: l.tabs[(i + delta + l.tabs.length) % l.tabs.length].id };
      }),

    openPane: (wsId, pane, opts) => {
      const paneId = L.uid("p");
      const full: L.Pane = { ...pane, id: paneId };
      let result = paneId;
      update(wsId, (l) => {
        // Reuse an existing pane showing the same file/diff instead of piling up duplicates.
        if (opts?.reuse) {
          for (const tab of l.tabs) {
            const hit = L.panes(tab.root).find((p) => JSON.stringify(p.content) === JSON.stringify(pane.content) || (p.content.kind === pane.content.kind && p.content.kind !== "terminal" && "path" in p.content && "path" in pane.content && p.content.path === pane.content.path));
            if (hit) {
              result = hit.id;
              return { activeTabId: tab.id, tabs: l.tabs.map((t) => (t.id === tab.id ? { ...t, activePaneId: hit.id, root: L.updatePane(t.root, hit.id, { content: pane.content }) } : t)) };
            }
          }
        }
        let tabs = l.tabs;
        let tabId = opts?.tabId ?? l.activeTabId;
        if (!tabId || !tabs.find((t) => t.id === tabId)) {
          tabId = L.uid("t");
          tabs = [...tabs, { id: tabId, title: pane.title, root: null, activePaneId: null }];
        }
        tabs = tabs.map((t) => {
          if (t.id !== tabId) return t;
          const target = t.activePaneId ?? L.firstPane(t.root)?.id ?? null;
          const root = t.root && target ? L.splitPane(t.root, target, opts?.split ?? "row", full) : L.leaf(full);
          return { ...t, root, activePaneId: paneId, title: t.root ? t.title : pane.title };
        });
        return { tabs, activeTabId: tabId };
      });
      return result;
    },

    closePane: async (wsId, paneId) => {
      const l = get().layouts[wsId];
      const tab = l?.tabs.find((t) => L.findPane(t.root, paneId));
      const pane = tab && L.findPane(tab.root, paneId);
      if (!l || !tab || !pane) return;
      if (pane.content.kind === "terminal") await api.terminalKill(pane.content.terminalId).catch(() => {});
      update(wsId, (cur) => {
        const tabs = cur.tabs
          .map((t) => {
            if (t.id !== tab.id) return t;
            const root = L.removePane(t.root, paneId);
            const activePaneId = t.activePaneId === paneId ? (L.firstPane(root)?.id ?? null) : t.activePaneId;
            return { ...t, root, activePaneId };
          })
          // an emptied tab disappears, except the last one which stays as an empty canvas
          .filter((t) => t.root || cur.tabs.length === 1);
        const activeTabId = tabs.find((t) => t.id === cur.activeTabId) ? cur.activeTabId : (tabs[0]?.id ?? null);
        return { tabs, activeTabId };
      });
    },

    focusPane: (wsId, paneId) =>
      update(wsId, (l) => {
        const tab = l.tabs.find((t) => L.findPane(t.root, paneId));
        if (!tab || (tab.activePaneId === paneId && l.activeTabId === tab.id)) return l;
        return { ...mapTab(l, tab.id, (t) => ({ ...t, activePaneId: paneId })), activeTabId: tab.id };
      }),

    cyclePane: (wsId, delta) =>
      update(wsId, (l) => {
        const tab = l.tabs.find((t) => t.id === l.activeTabId);
        if (!tab) return l;
        const next = L.cyclePane(tab.root, tab.activePaneId, delta);
        return mapTab(l, tab.id, (t) => ({ ...t, activePaneId: next }));
      }),

    resize: (wsId, tabId, splitId, sizes) => update(wsId, (l) => mapTab(l, tabId, (t) => ({ ...t, root: L.setSizes(t.root, splitId, sizes) }))),

    patchPane: (wsId, paneId, patch) =>
      update(wsId, (l) => ({ ...l, tabs: l.tabs.map((t) => (L.findPane(t.root, paneId) ? { ...t, root: L.updatePane(t.root, paneId, patch) } : t)) })),

    spawn: async (req, opts) => {
      const info = await api.terminalSpawn(req);
      set((s) => ({ terminals: { ...s.terminals, [info.id]: info } }));
      const tabId = opts?.newTab ? get().addTab(req.workspaceId, info.title) : undefined;
      get().openPane(req.workspaceId, { title: info.title, content: { kind: "terminal", terminalId: info.id } }, { split: opts?.split, tabId });
      return info;
    },

    paneForTerminal: (terminalId) => {
      for (const [wsId, l] of Object.entries(get().layouts)) {
        for (const t of l.tabs) {
          const p = L.panes(t.root).find((x) => x.content.kind === "terminal" && x.content.terminalId === terminalId);
          if (p) return { wsId, tabId: t.id, paneId: p.id };
        }
      }
      return null;
    },
  };
});

