import { FileDiff, FolderTree, GitPullRequest, History, Plug, X } from "lucide-react";
import { selectWorkspace, useData } from "@/stores/data";
import { useUi, type RightPanel as Kind } from "@/stores/ui";
import { ChangesPanel } from "./ChangesPanel";
import { FilesPanel } from "./FilesPanel";
import { HistoryPanel } from "./HistoryPanel";
import { PortsPanel } from "./PortsPanel";
import { PrPanel } from "./PrPanel";
import clsx from "clsx";

const TABS: { id: Exclude<Kind, null>; icon: typeof FileDiff; label: string }[] = [
  { id: "changes", icon: FileDiff, label: "Changes" },
  { id: "files", icon: FolderTree, label: "Files" },
  { id: "history", icon: History, label: "History" },
  { id: "pr", icon: GitPullRequest, label: "PR" },
  { id: "ports", icon: Plug, label: "Ports" },
];

export function RightPanel() {
  const panel = useUi((s) => s.rightPanel);
  const wsId = useUi((s) => s.activeWorkspaceId);
  const ws = useData(selectWorkspace(wsId));
  if (!panel || !ws) return null;
  return (
    <aside className="rightpanel">
      <div className="rp-head">
        <div className="rp-tabs">
          {TABS.map((t) => (
            <button key={t.id} className={clsx(panel === t.id && "on")} onClick={() => useUi.getState().setRight(t.id)}><t.icon size={13} />{t.label}</button>
          ))}
        </div>
        <button className="iconbtn sm" onClick={() => useUi.getState().setRight(null)}><X size={14} /></button>
      </div>
      <div className="rp-body" key={ws.id + panel}>
        {panel === "changes" && <ChangesPanel ws={ws} />}
        {panel === "files" && <FilesPanel ws={ws} />}
        {panel === "history" && <HistoryPanel ws={ws} />}
        {panel === "pr" && <PrPanel ws={ws} />}
        {panel === "ports" && <PortsPanel ws={ws} />}
      </div>
    </aside>
  );
}
