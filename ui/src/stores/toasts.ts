import { create } from "zustand";

export interface Toast {
  id: number;
  kind: "info" | "success" | "error" | "warning";
  title: string;
  message?: string;
  action?: { label: string; run: () => void };
  ttl: number;
}

interface ToastState {
  toasts: Toast[];
  push: (t: Omit<Toast, "id" | "ttl"> & { ttl?: number }) => number;
  dismiss: (id: number) => void;
}

let n = 1;
export const useToasts = create<ToastState>((set, get) => ({
  toasts: [],
  push: (t) => {
    const id = n++;
    const ttl = t.ttl ?? (t.kind === "error" ? 9000 : 4500);
    set((s) => ({ toasts: [...s.toasts.slice(-4), { ...t, id, ttl }] }));
    if (ttl > 0) setTimeout(() => get().dismiss(id), ttl);
    return id;
  },
  dismiss: (id) => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),
}));

export const toast = {
  info: (title: string, message?: string) => useToasts.getState().push({ kind: "info", title, message }),
  success: (title: string, message?: string) => useToasts.getState().push({ kind: "success", title, message }),
  warning: (title: string, message?: string) => useToasts.getState().push({ kind: "warning", title, message }),
  error: (title: string, message?: string) => useToasts.getState().push({ kind: "error", title, message }),
};

export function toastError(title: string, e: unknown) {
  toast.error(title, e instanceof Error ? e.message : String(e));
}
