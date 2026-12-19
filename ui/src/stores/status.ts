import { create } from "zustand";
import type { AgentEvent, AgentStatus, DetectedPort, ResourceSample } from "@/types";

const RANK: Record<AgentStatus, number> = { attention: 4, working: 3, review: 2, exited: 1, idle: 0 };

interface StatusState {
  panes: Record<string, AgentEvent>;
  ports: DetectedPort[];
  resources: Record<string, ResourceSample>;
  apply: (e: AgentEvent) => void;
  seed: (list: AgentEvent[]) => void;
  setPorts: (p: DetectedPort[]) => void;
  setResources: (r: ResourceSample[]) => void;
}

export const useStatus = create<StatusState>((set) => ({
  panes: {},
  ports: [],
  resources: {},
  apply: (e) =>
    set((s) => {
      const panes = { ...s.panes };
      if (e.status === "idle") delete panes[e.paneId];
      else panes[e.paneId] = e;
      return { panes };
    }),
  seed: (list) => set({ panes: Object.fromEntries(list.map((e) => [e.paneId, e])) }),
  setPorts: (ports) => set({ ports }),
  setResources: (r) => set({ resources: Object.fromEntries(r.map((x) => [x.workspaceId, x])) }),
}));

export function workspaceStatus(panes: Record<string, AgentEvent>, workspaceId: string): AgentStatus {
  let best: AgentStatus = "idle";
  for (const e of Object.values(panes)) if (e.workspaceId === workspaceId && RANK[e.status] > RANK[best]) best = e.status;
  return best;
}

export function useWorkspaceStatus(workspaceId: string): AgentStatus {
  return useStatus((s) => workspaceStatus(s.panes, workspaceId));
}
