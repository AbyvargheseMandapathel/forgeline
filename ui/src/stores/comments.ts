import { create } from "zustand";
import { api } from "@/lib/ipc";
import type { ReviewComment } from "@/types";

interface CommentState {
  byWs: Record<string, ReviewComment[] | undefined>;
  load: (wsId: string) => Promise<void>;
  add: (wsId: string, file: string, line: number, side: "old" | "new", text: string) => Promise<void>;
  edit: (wsId: string, id: string, text: string) => Promise<void>;
  resolve: (wsId: string, id: string, resolved: boolean) => Promise<void>;
  remove: (wsId: string, id: string) => Promise<void>;
  clear: (wsId: string, resolvedOnly: boolean) => Promise<void>;
}

export const useComments = create<CommentState>((set, get) => ({
  byWs: {},
  load: async (wsId) => {
    const list = await api.commentList(wsId);
    set((s) => ({ byWs: { ...s.byWs, [wsId]: list } }));
  },
  add: async (wsId, file, line, side, text) => {
    const c = await api.commentAdd(wsId, file, line, side, text);
    set((s) => ({ byWs: { ...s.byWs, [wsId]: [...(s.byWs[wsId] ?? []), c] } }));
  },
  edit: async (wsId, id, text) => {
    await api.commentUpdate(id, text);
    set((s) => ({ byWs: { ...s.byWs, [wsId]: (s.byWs[wsId] ?? []).map((c) => (c.id === id ? { ...c, text } : c)) } }));
  },
  resolve: async (wsId, id, resolved) => {
    await api.commentUpdate(id, undefined, resolved);
    set((s) => ({ byWs: { ...s.byWs, [wsId]: (s.byWs[wsId] ?? []).map((c) => (c.id === id ? { ...c, resolved } : c)) } }));
  },
  remove: async (wsId, id) => {
    await api.commentDelete(id);
    set((s) => ({ byWs: { ...s.byWs, [wsId]: (s.byWs[wsId] ?? []).filter((c) => c.id !== id) } }));
  },
  clear: async (wsId, resolvedOnly) => {
    await api.commentClear(wsId, resolvedOnly);
    await get().load(wsId);
  },
}));
