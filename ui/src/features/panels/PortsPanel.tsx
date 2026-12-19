import { openUrl } from "@tauri-apps/plugin-opener";
import { ExternalLink, Globe, Link2, Skull } from "lucide-react";
import { useMemo } from "react";
import { askConfirm, copyText, openBrowser } from "@/lib/actions";
import { api } from "@/lib/ipc";
import { useLayouts } from "@/stores/layouts";
import { useStatus } from "@/stores/status";
import { toast, toastError } from "@/stores/toasts";
import { useData } from "@/stores/data";
import type { Workspace } from "@/types";

export function PortsPanel({ ws }: { ws: Workspace }) {
  const all = useStatus((s) => s.ports);
  const workspaces = useData((s) => s.workspaces);
  const mine = useMemo(() => all.filter((p) => p.workspaceId === ws.id), [all, ws.id]);
  const others = useMemo(() => all.filter((p) => p.workspaceId !== ws.id), [all, ws.id]);

  const openInPane = (port: number) => {
    useLayouts.getState().openPane(ws.id, { title: `localhost:${port}`, content: { kind: "browser", url: `http://localhost:${port}` } }, { split: "row" });
  };
  const kill = async (pid: number, name: string) => {
    if (!(await askConfirm(`Stop ${name}?`, `This ends process ${pid} and its children.`, true, "Stop process"))) return;
    try { await api.killPortProcess(pid); toast.success("Process stopped"); } catch (e) { toastError("Couldn't stop process", e); }
  };

  const row = (p: (typeof all)[number], dim = false) => (
    <div key={`${p.workspaceId}-${p.port}`} className="port-row" style={{ opacity: dim ? 0.6 : 1 }}>
      <span className="port-num mono">:{p.port}</span>
      <div className="grow" style={{ minWidth: 0 }}>
        <div className="truncate">{p.process || "process"}</div>
        <div className="muted mono" style={{ fontSize: 11 }}>pid {p.pid} · {p.address}{dim && ` · ${workspaces.find((w) => w.id === p.workspaceId)?.name ?? ""}`}</div>
      </div>
      <button className="iconbtn sm" data-tip="Preview in pane" onClick={() => openInPane(p.port)}><Globe size={14} /></button>
      <button className="iconbtn sm" data-tip="Open in browser" onClick={() => void openUrl(`http://localhost:${p.port}`)}><ExternalLink size={14} /></button>
      <button className="iconbtn sm" data-tip="Copy URL" onClick={() => void copyText(`http://localhost:${p.port}`, "URL copied")}><Link2 size={14} /></button>
      <button className="iconbtn sm" data-tip="Stop process" onClick={() => void kill(p.pid, p.process)}><Skull size={14} /></button>
    </div>
  );

  return (
    <div className="panel-scroll">
      {mine.length === 0 ? (
        <div className="empty"><div className="ico"><Globe size={20} /></div><h3>No dev servers yet</h3><p>Start one in a terminal — ports opened by this workspace's processes appear here automatically.</p>
          <button className="btn sm" onClick={() => openBrowser("")}>Open a browser pane</button></div>
      ) : mine.map((p) => row(p))}
      {others.length > 0 && <><div className="sec-head"><span>Other workspaces</span></div>{others.map((p) => row(p, true))}</>}
    </div>
  );
}
