import clsx from "clsx";
import { Columns2, Diff, FileText, Globe, Maximize2, Minimize2, Rows2, SquareTerminal, X } from "lucide-react";
import { memo } from "react";
import { AgentIcon } from "@/components/AgentIcon";
import { StatusDot } from "@/components/StatusDot";
import { newTerminal } from "@/lib/actions";
import type { Pane } from "@/lib/layout";
import { BrowserView } from "@/features/browser/BrowserView";
import { DiffView } from "@/features/diff/DiffView";
import { FileEditor } from "@/features/editor/FileEditor";
import { TerminalView } from "@/features/terminal/TerminalView";
import { useData } from "@/stores/data";
import { useLayouts } from "@/stores/layouts";
import { useStatus } from "@/stores/status";
import { useUi } from "@/stores/ui";

interface Props {
  workspaceId: string;
  pane: Pane;
  active: boolean;
}

export const PaneFrame = memo(function PaneFrame({ workspaceId, pane, active }: Props) {
  const c = pane.content;
  const termId = c.kind === "terminal" ? c.terminalId : null;
  const info = useLayouts((s) => (termId ? s.terminals[termId] : undefined));
  const preset = useData((s) => (info?.agentId ? s.presets.find((p) => p.id === info.agentId) : undefined));
  const status = useStatus((s) => (termId ? s.panes[termId]?.status : undefined)) ?? "idle";
  const zoom = useUi((s) => s.zoomPane);
  const zoomed = zoom === pane.id;
  const { focusPane, closePane } = useLayouts.getState();

  const Icon = c.kind === "file" ? FileText : c.kind === "diff" ? Diff : c.kind === "browser" ? Globe : SquareTerminal;

  return (
    <div className={clsx("pane", active && "active", status !== "idle" && `st-${status}`, zoomed && "zoomed")} onMouseDownCapture={() => !active && focusPane(workspaceId, pane.id)}>
      <div className="pane-head">
        {c.kind === "terminal" ? <AgentIcon preset={preset} size={16} /> : <Icon size={14} className="muted" />}
        <span className="pane-title truncate">{pane.title}</span>
        {c.kind === "terminal" && <StatusDot status={status} size={13} />}
        <div className="pane-actions">
          {c.kind === "terminal" && (
            <>
              <button className="iconbtn sm" data-tip="Split right" onClick={() => void newTerminal("row")}><Columns2 size={13} /></button>
              <button className="iconbtn sm" data-tip="Split down" onClick={() => void newTerminal("col")}><Rows2 size={13} /></button>
            </>
          )}
          <button className="iconbtn sm" data-tip={zoomed ? "Restore" : "Maximize"} onClick={() => useUi.setState({ zoomPane: zoomed ? null : pane.id })}>{zoomed ? <Minimize2 size={13} /> : <Maximize2 size={13} />}</button>
          <button className="iconbtn sm" data-tip="Close pane" onClick={() => void closePane(workspaceId, pane.id)}><X size={14} /></button>
        </div>
      </div>
      <div className="pane-body">
        {c.kind === "terminal" && <TerminalView terminalId={c.terminalId} workspaceId={workspaceId} paneId={pane.id} active={active} onSplit={(d) => void newTerminal(d)} />}
        {c.kind === "file" && <FileEditor workspaceId={workspaceId} paneId={pane.id} path={c.path} line={c.line} />}
        {c.kind === "diff" && <DiffView workspaceId={workspaceId} path={c.path} target={c.target} untracked={c.untracked} />}
        {c.kind === "browser" && <BrowserView workspaceId={workspaceId} paneId={pane.id} url={c.url} />}
      </div>
    </div>
  );
});
