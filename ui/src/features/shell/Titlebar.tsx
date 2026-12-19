import { Logo } from "@/components/Logo";
import { getCurrentWindow } from "@tauri-apps/api/window";
import clsx from "clsx";
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, Command, FileDiff, FolderTree, GitPullRequest, Minus, PanelLeft, PanelRight, Plug, Square, Copy, X } from "lucide-react";
import { useEffect, useState } from "react";
import { Kbd } from "@/components/Kbd";
import { selectProject, selectWorkspace, useData } from "@/stores/data";
import { useGit } from "@/stores/git";
import { useStatus } from "@/stores/status";
import { useUi, type RightPanel } from "@/stores/ui";

const PANELS: { id: Exclude<RightPanel, null>; icon: typeof FileDiff; label: string; chord: string }[] = [
  { id: "changes", icon: FileDiff, label: "Changes", chord: "ctrl+shift+g" },
  { id: "files", icon: FolderTree, label: "Files", chord: "ctrl+shift+f" },
  { id: "pr", icon: GitPullRequest, label: "Pull request", chord: "ctrl+shift+r" },
  { id: "ports", icon: Plug, label: "Ports", chord: "ctrl+shift+u" },
];

export function Titlebar() {
  const { activeWorkspaceId, back, forward, sidebarOpen, rightPanel } = useUi();
  const ws = useData(selectWorkspace(activeWorkspaceId));
  const project = useData(selectProject(ws?.projectId));
  const git = useGit((s) => (ws ? s.status[ws.id] : undefined));
  const portCount = useStatus((s) => s.ports.filter((p) => p.workspaceId === activeWorkspaceId).length);
  const changeCount = git?.files.length ?? 0;
  const [maximized, setMaximized] = useState(false);
  const win = getCurrentWindow();

  useEffect(() => {
    const sync = () => void win.isMaximized().then(setMaximized);
    sync();
    const un = win.onResized(sync);
    return () => void un.then((f) => f());
  }, [win]);

  return (
    <header className="titlebar" data-tauri-drag-region>
      <div className="tb-left" data-tauri-drag-region>
        <Logo className="logo" size={22} />
        <button className={clsx("iconbtn", sidebarOpen && "active")} data-tip="Toggle sidebar" onClick={() => useUi.getState().toggleSidebar()}><PanelLeft size={16} /></button>
        <button className="iconbtn" disabled={!back.length} onClick={() => useUi.getState().goBack()} data-tip="Back"><ArrowLeft size={15} /></button>
        <button className="iconbtn" disabled={!forward.length} onClick={() => useUi.getState().goForward()} data-tip="Forward"><ArrowRight size={15} /></button>
      </div>

      <div className="tb-center" data-tauri-drag-region>
        {ws && project ? (
          <div className="crumb" data-tauri-drag-region>
            <span className="proj-dot" style={{ background: project.color }} />
            <span className="muted" data-tauri-drag-region>{project.name}</span>
            <span className="muted">/</span>
            <b data-tauri-drag-region>{ws.name}</b>
            <span className="chip mono">{git?.branch ?? ws.branch}</span>
            {git && git.ahead > 0 && <span className="chip ok"><ArrowUp size={10} />{git.ahead}</span>}
            {git && git.behind > 0 && <span className="chip warn"><ArrowDown size={10} />{git.behind}</span>}
          </div>
        ) : (
          <span className="muted" data-tauri-drag-region>Forgeline</span>
        )}
      </div>

      <div className="tb-right" data-tauri-drag-region>
        <button className="palette-btn" onClick={() => useUi.getState().setOverlay("commands")}>
          <Command size={12} /> <span>Search or run command</span> <Kbd chord="ctrl+shift+p" />
        </button>
        <div className="tb-panels">
          {PANELS.map((p) => (
            <button key={p.id} className={clsx("iconbtn", rightPanel === p.id && "active")} data-tip={p.label} data-tip-pos="bottom-end" disabled={!ws} onClick={() => useUi.getState().toggleRight(p.id)}>
              <p.icon size={15} />
              {p.id === "changes" && changeCount > 0 && <i className="pip">{changeCount > 99 ? "99+" : changeCount}</i>}
              {p.id === "ports" && portCount > 0 && <i className="pip">{portCount}</i>}
            </button>
          ))}
          <button className={clsx("iconbtn", rightPanel && "active")} data-tip="Toggle side panel" data-tip-pos="bottom-end" onClick={() => useUi.getState().toggleRight()}><PanelRight size={16} /></button>
        </div>
        <div className="winctl">
          <button onClick={() => void win.minimize()} aria-label="Minimize"><Minus size={14} /></button>
          <button onClick={() => void win.toggleMaximize()} aria-label="Maximize">{maximized ? <Copy size={12} /> : <Square size={11} />}</button>
          <button className="close" onClick={() => void win.close()} aria-label="Close"><X size={15} /></button>
        </div>
      </div>
    </header>
  );
}
