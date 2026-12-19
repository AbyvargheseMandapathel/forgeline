import { create } from "zustand";
import { api } from "@/lib/ipc";
import type { BranchDiffFile, PrInfo, RepoStatus } from "@/types";

interface GitState {
  status: Record<string, RepoStatus | undefined>;
  branchFiles: Record<string, BranchDiffFile[] | undefined>;
  pr: Record<string, PrInfo | null | undefined>;
  errors: Record<string, string | undefined>;
  tick: Record<string, number>;
  refresh: (wsId: string) => Promise<void>;
  refreshBranch: (wsId: string) => Promise<void>;
  refreshPr: (wsId: string) => Promise<void>;
  bump: (wsId: string) => void;
}

const inflight: Record<string, Promise<void> | undefined> = {};
const queued: Record<string, boolean> = {};

export const useGit = create<GitState>((set, get) => ({
  status: {},
  branchFiles: {},
  pr: {},
  errors: {},
  tick: {},

  // Coalesces bursts of file events into at most one trailing refresh.
  refresh: async (wsId) => {
    if (inflight[wsId]) {
      queued[wsId] = true;
      return inflight[wsId];
    }
    inflight[wsId] = (async () => {
      try {
        const st = await api.gitStatus(wsId);
        set((s) => ({ status: { ...s.status, [wsId]: st }, errors: { ...s.errors, [wsId]: undefined } }));
      } catch (e) {
        set((s) => ({ errors: { ...s.errors, [wsId]: (e as Error).message } }));
      } finally {
        inflight[wsId] = undefined;
        if (queued[wsId]) {
          queued[wsId] = false;
          void get().refresh(wsId);
        }
      }
    })();
    return inflight[wsId];
  },

  refreshBranch: async (wsId) => {
    try {
      const f = await api.gitBranchChanges(wsId);
      set((s) => ({ branchFiles: { ...s.branchFiles, [wsId]: f } }));
    } catch {
      set((s) => ({ branchFiles: { ...s.branchFiles, [wsId]: [] } }));
    }
  },

  refreshPr: async (wsId) => {
    try {
      const pr = await api.ghPrGet(wsId);
      set((s) => ({ pr: { ...s.pr, [wsId]: pr } }));
    } catch {
      set((s) => ({ pr: { ...s.pr, [wsId]: null } }));
    }
  },

  /** Signals diff views to reload (stage/unstage/commit happened). */
  bump: (wsId) => set((s) => ({ tick: { ...s.tick, [wsId]: (s.tick[wsId] ?? 0) + 1 } })),
}));
