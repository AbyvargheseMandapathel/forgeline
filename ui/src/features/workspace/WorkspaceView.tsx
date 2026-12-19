import { useShallow } from "zustand/react/shallow";
import { FolderGit2, GitBranch, Sparkles, SquareTerminal, TerminalSquare } from "lucide-react";
import { useEffect } from "react";
import { AgentIcon } from "@/components/AgentIcon";
import { Kbd } from "@/components/Kbd";
import { newAgent, newTerminal } from "@/lib/actions";
import * as L from "@/lib/layout";
import { useData } from "@/stores/data";
import { useLayouts } from "@/stores/layouts";
import { useUi } from "@/stores/ui";
import { PaneFrame } from "./PaneFrame";
import { PaneTree } from "./PaneTree";
import { TabBar } from "./TabBar";

export function WorkspaceView({ workspaceId }: { workspaceId: string }) {
  const ws = useData((s) => s.workspaces.find((w) => w.id === workspaceId));
  const missing = useData((s) => s.missing.has(workspaceId));
  const layout = useLayouts((s) => s.layouts[workspaceId]);
  const loading = useLayouts((s) => s.loading[workspaceId]);
  const presets = useData(useShallow((s) => s.presets.filter((p) => p.enabled)));
  const installed = useData((s) => s.installed);
  const zoom = useUi((s) => s.zoomPane);
  const { load, resize } = useLayouts.getState();

  useEffect(() => { void load(workspaceId); }, [workspaceId, load]);
  useEffect(() => { useUi.setState({ zoomPane: null }); }, [workspaceId]);

  if (!ws) return null;
  if (missing) {
    return (
      <div className="empty fill">
        <div className="ico"><FolderGit2 size={22} /></div>
        <h3>Folder not found</h3>
        <p className="mono">{ws.path}</p>
        <p>This workspace's folder was moved or deleted. You can remove it from the sidebar.</p>
      </div>
    );
  }

  const tab = layout?.tabs.find((t) => t.id === layout.activeTabId) ?? null;
  const zoomed = zoom && tab ? L.findPane(tab.root, zoom) : null;

  return (
    <div className="wsview">
      <TabBar workspaceId={workspaceId} />
      <div className="canvas">
        {loading && !layout ? (
          <div className="empty fill"><span className="spinner lg" /></div>
        ) : zoomed ? (
          <PaneFrame workspaceId={workspaceId} pane={zoomed} active />
        ) : tab?.root ? (
          <PaneTree workspaceId={workspaceId} tabId={tab.id} node={tab.root} activePaneId={tab.activePaneId} onResize={(splitId, sizes) => resize(workspaceId, tab.id, splitId, sizes)} />
        ) : (
          <div className="start">
            <div className="start-card">
              <div className="row" style={{ gap: 10 }}>
                <GitBranch size={18} className="muted" />
                <div>
                  <div className="start-title">{ws.name}</div>
                  <div className="muted mono" style={{ fontSize: 11.5 }}>{ws.branch} · from {ws.baseBranch}</div>
                </div>
              </div>
              <div className="start-grid">
                {presets.slice(0, 6).map((p) => (
                  <button key={p.id} className="start-agent" onClick={() => void newAgent(p.id)}>
                    <AgentIcon preset={p} size={26} />
                    <span className="grow" style={{ textAlign: "left" }}>
                      <b>{p.name}</b>
                      <small className={installed[p.id] && !installed[p.id].installed ? "warn-text" : "muted"}>{installed[p.id] && !installed[p.id].installed ? "not found on PATH" : p.command}</small>
                    </span>
                  </button>
                ))}
              </div>
              <div className="row" style={{ justifyContent: "center", gap: 10 }}>
                <button className="btn" onClick={() => void newTerminal()}><TerminalSquare size={14} /> Plain terminal</button>
                <button className="btn ghost" onClick={() => void newAgent()}><Sparkles size={14} /> Default agent</button>
              </div>
              <div className="muted" style={{ textAlign: "center", fontSize: 11.5 }}>
                <SquareTerminal size={12} style={{ verticalAlign: -2 }} /> New terminal <Kbd chord="ctrl+shift+t" /> &nbsp; New agent <Kbd chord="ctrl+shift+a" />
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
