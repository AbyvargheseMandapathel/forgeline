import clsx from "clsx";
import { Plus, SquareTerminal, Sparkles, X } from "lucide-react";
import { useState } from "react";
import { openContextMenu } from "@/components/Menu";
import { newAgent, newTerminal } from "@/lib/actions";
import * as L from "@/lib/layout";
import { useLayouts } from "@/stores/layouts";
import { useStatus } from "@/stores/status";

export function TabBar({ workspaceId }: { workspaceId: string }) {
  const layout = useLayouts((s) => s.layouts[workspaceId]);
  const panesStatus = useStatus((s) => s.panes);
  const { setActiveTab, closeTab, renameTab, addTab } = useLayouts.getState();
  const [editing, setEditing] = useState<string | null>(null);
  const tabs = layout?.tabs ?? [];

  return (
    <div className="tabbar">
      <div className="tabs">
        {tabs.map((t) => {
          const terms = L.panes(t.root).filter((p) => p.content.kind === "terminal").map((p) => (p.content as { terminalId: string }).terminalId);
          const sts = terms.map((id) => panesStatus[id]?.status).filter(Boolean);
          const dot = sts.includes("attention") ? "attention" : sts.includes("working") ? "working" : sts.includes("review") ? "review" : null;
          return (
            <div key={t.id} className={clsx("tab", t.id === layout?.activeTabId && "active")} onClick={() => setActiveTab(workspaceId, t.id)}
              onDoubleClick={() => setEditing(t.id)}
              onAuxClick={(e) => e.button === 1 && closeTab(workspaceId, t.id)}
              onContextMenu={(e) => openContextMenu(e, [
                { label: "Rename tab", onClick: () => setEditing(t.id) },
                { label: "Close tab", onClick: () => closeTab(workspaceId, t.id) },
              ])}>
              {dot && <span className={`tab-dot ${dot}`} />}
              {editing === t.id ? (
                <input autoFocus className="tab-edit" defaultValue={t.title} onBlur={(e) => { renameTab(workspaceId, t.id, e.target.value.trim() || t.title); setEditing(null); }}
                  onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); if (e.key === "Escape") setEditing(null); }} onClick={(e) => e.stopPropagation()} />
              ) : (
                <span className="truncate">{t.title}</span>
              )}
              <button className="iconbtn sm close" onClick={(e) => { e.stopPropagation(); closeTab(workspaceId, t.id); }}><X size={12} /></button>
            </div>
          );
        })}
      </div>
      <div className="tab-actions">
        <button className="iconbtn" data-tip="New terminal" onClick={() => void newTerminal()}><SquareTerminal size={15} /></button>
        <button className="iconbtn" data-tip="New agent session" onClick={() => void newAgent()}><Sparkles size={15} /></button>
        <button className="iconbtn" data-tip="New empty tab" onClick={() => addTab(workspaceId, "Tab")}><Plus size={16} /></button>
      </div>
    </div>
  );
}
