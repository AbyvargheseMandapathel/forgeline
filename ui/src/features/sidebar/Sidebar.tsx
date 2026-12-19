import clsx from "clsx";
import { Archive, ChevronRight, FolderPlus, GitBranch, Pin, Plus, RotateCcw, Search, Settings, Timer, TriangleAlert } from "lucide-react";
import { useMemo, useState } from "react";
import { StatusDot } from "@/components/StatusDot";
import { openContextMenu } from "@/components/Menu";
import { archiveWorkspace, copyText, openWorkspace, pinWorkspace, removeWorkspaceFlow } from "@/lib/actions";
import { relativeTime } from "@/lib/format";
import { api } from "@/lib/ipc";
import { useData } from "@/stores/data";
import { useStatus, useWorkspaceStatus } from "@/stores/status";
import { toast, toastError } from "@/stores/toasts";
import { useUi } from "@/stores/ui";
import type { Project, Workspace } from "@/types";

function WorkspaceRow({ ws, project }: { ws: Workspace; project: Project }) {
  const active = useUi((s) => s.activeWorkspaceId === ws.id);
  const status = useWorkspaceStatus(ws.id);
  const missing = useData((s) => s.missing.has(ws.id));
  const resources = useStatus((s) => s.resources[ws.id]);
  const openDialog = useUi.getState().openDialog;
  const [dropping, setDropping] = useState(false);

  const menu = (e: React.MouseEvent) =>
    openContextMenu(e, [
      { label: "Open", onClick: () => openWorkspace(ws.id) },
      { label: "Rename…", onClick: () => openDialog({ type: "renameWorkspace", id: ws.id }) },
      { label: ws.pinned ? "Unpin" : "Pin to top", onClick: () => void pinWorkspace(ws) },
      { type: "sep" },
      { label: "Open in editor", onClick: () => void api.openInEditor(ws.id).catch((e) => toastError("Couldn't open editor", e)) },
      { label: "Reveal in Explorer", onClick: () => void api.revealInExplorer(ws.id).catch((e) => toastError("Couldn't open Explorer", e)) },
      { label: "Copy path", onClick: () => void copyText(ws.path, "Path copied") },
      { label: "Copy branch name", onClick: () => void copyText(ws.branch, "Branch copied") },
      { type: "sep" },
      ...(ws.kind === "worktree"
        ? [{ label: "Archive", onClick: () => void archiveWorkspace(ws, true) }, { label: "Delete…", danger: true, onClick: () => void removeWorkspaceFlow(ws) }]
        : [{ label: "Main checkout (can't be deleted)", disabled: true, onClick: () => {} }]),
    ]);

  return (
    <div
      className={clsx("ws-row", active && "active", dropping && "drop", missing && "missing")}
      onClick={() => openWorkspace(ws.id)}
      onContextMenu={menu}
      draggable
      onDragStart={(e) => { e.dataTransfer.setData("text/ws", ws.id); e.dataTransfer.effectAllowed = "move"; }}
      onDragOver={(e) => { if (e.dataTransfer.types.includes("text/ws")) { e.preventDefault(); setDropping(true); } }}
      onDragLeave={() => setDropping(false)}
      onDrop={(e) => {
        setDropping(false);
        const from = e.dataTransfer.getData("text/ws");
        if (!from || from === ws.id) return;
        const list = useData.getState().workspaces.filter((w) => w.projectId === project.id);
        const moving = list.find((w) => w.id === from);
        if (!moving) return;
        const rest = list.filter((w) => w.id !== from);
        const at = rest.findIndex((w) => w.id === ws.id);
        rest.splice(at, 0, moving);
        void api.workspaceReorder(rest.map((w) => w.id)).then(() => useData.getState().refreshWorkspaces());
      }}
    >
      <span className="ws-ico">
        {missing ? <TriangleAlert size={14} color="var(--warn)" /> : status !== "idle" && status !== "exited" ? <StatusDot status={status} size={14} /> : <GitBranch size={14} />}
      </span>
      <div className="ws-main">
        <div className="ws-name truncate">{ws.name}{ws.kind === "main" && <span className="badge" style={{ marginLeft: 6 }}>main</span>}</div>
        <div className="ws-sub truncate mono">{ws.kind === "main" ? ws.branch : ws.note || ws.branch}</div>
      </div>
      <div className="ws-meta">
        {ws.pinned && <Pin size={11} className="muted" />}
        {ws.prNumber != null && <span className="badge accent">#{ws.prNumber}</span>}
        {resources && resources.cpu > 40 && <span className="badge warn" title={`${resources.processes} processes`}>{Math.round(resources.cpu)}%</span>}
        {status === "review" && <span className="ws-time">ready</span>}
        {status === "idle" && ws.kind === "worktree" && <span className="ws-time">{relativeTime(ws.lastOpenedAt)}</span>}
      </div>
    </div>
  );
}

function ProjectGroup({ project, workspaces, filter }: { project: Project; workspaces: Workspace[]; filter: string }) {
  const openDialog = useUi.getState().openDialog;
  const collapsed = project.collapsed && !filter;
  const attention = useStatus((s) => Object.values(s.panes).filter((p) => workspaces.some((w) => w.id === p.workspaceId) && (p.status === "attention" || p.status === "review")).length);

  const toggle = () => {
    void api.projectUpdate({ ...project, collapsed: !project.collapsed }).then(() => useData.getState().refreshWorkspaces());
  };

  return (
    <div className="proj">
      <div
        className="proj-head"
        onClick={toggle}
        onContextMenu={(e) =>
          openContextMenu(e, [
            { label: "New workspace…", onClick: () => openDialog({ type: "newWorkspace", projectId: project.id }) },
            { label: "Sync existing worktrees", onClick: () => void api.projectSync(project.id).then((n) => { toast.success(n ? `Imported ${n} worktree${n > 1 ? "s" : ""}` : "Already up to date"); return useData.getState().refreshWorkspaces(); }).catch((e) => toastError("Sync failed", e)) },
            { type: "sep" },
            { label: "Project settings…", onClick: () => openDialog({ type: "projectSettings", id: project.id }) },
            { label: "Reveal in Explorer", onClick: () => { const main = useData.getState().workspaces.find((w) => w.projectId === project.id && w.kind === "main"); main && void api.revealInExplorer(main.id); } },
            { type: "sep" },
            { label: "Remove project…", danger: true, onClick: () => openDialog({ type: "removeProject", id: project.id }) },
          ])
        }
        draggable
        onDragStart={(e) => e.dataTransfer.setData("text/proj", project.id)}
        onDragOver={(e) => e.dataTransfer.types.includes("text/proj") && e.preventDefault()}
        onDrop={(e) => {
          const from = e.dataTransfer.getData("text/proj");
          if (!from || from === project.id) return;
          const list = useData.getState().projects;
          const moving = list.find((p) => p.id === from);
          if (!moving) return;
          const rest = list.filter((p) => p.id !== from);
          rest.splice(rest.findIndex((p) => p.id === project.id), 0, moving);
          void api.projectReorder(rest.map((p) => p.id)).then(() => useData.getState().refreshWorkspaces());
        }}
      >
        <ChevronRight size={13} className={clsx("chev", !collapsed && "open")} />
        <span className="proj-dot" style={{ background: project.color }} />
        <span className="proj-name truncate">{project.name}</span>
        {collapsed && attention > 0 && <span className="badge warn">{attention}</span>}
        <span className="proj-count">{workspaces.length}</span>
        <button className="iconbtn sm" data-tip="New workspace" onClick={(e) => { e.stopPropagation(); openDialog({ type: "newWorkspace", projectId: project.id }); }}><Plus size={14} /></button>
      </div>
      {!collapsed && <div className="proj-body">{workspaces.map((w) => <WorkspaceRow key={w.id} ws={w} project={project} />)}</div>}
    </div>
  );
}

export function Sidebar() {
  const projects = useData((s) => s.projects);
  const workspaces = useData((s) => s.workspaces);
  const archived = useData((s) => s.archived);
  const filter = useUi((s) => s.sidebarFilter);
  const [showArchived, setShowArchived] = useState(false);
  const openDialog = useUi.getState().openDialog;
  const q = filter.trim().toLowerCase();

  const groups = useMemo(
    () =>
      projects
        .map((p) => ({ project: p, items: workspaces.filter((w) => w.projectId === p.id && (!q || `${w.name} ${w.branch} ${p.name} ${w.note ?? ""}`.toLowerCase().includes(q))) }))
        .filter((g) => !q || g.items.length > 0),
    [projects, workspaces, q],
  );

  return (
    <aside className="sidebar">
      <div className="sb-search">
        <Search size={13} className="muted" />
        <input value={filter} onChange={(e) => useUi.getState().setFilter(e.target.value)} placeholder="Filter workspaces" spellCheck={false} />
        {filter && <button className="iconbtn sm" onClick={() => useUi.getState().setFilter("")}>×</button>}
      </div>
      <div className="sb-list">
        {projects.length === 0 ? (
          <div className="empty">
            <div className="ico"><FolderPlus size={20} /></div>
            <h3>No projects yet</h3>
            <p>Add a git repository to start running agents in parallel worktrees.</p>
            <button className="btn primary" onClick={() => openDialog({ type: "addProject" })}>Add project</button>
          </div>
        ) : groups.length === 0 ? (
          <div className="empty"><p>No workspaces match “{filter}”.</p></div>
        ) : (
          groups.map((g) => <ProjectGroup key={g.project.id} project={g.project} workspaces={g.items} filter={q} />)
        )}
        {showArchived && archived.length > 0 && (
          <div className="proj">
            <div className="proj-head static"><Archive size={12} /><span className="proj-name">Archived</span></div>
            {archived.map((w) => (
              <div key={w.id} className="ws-row archived">
                <span className="ws-ico"><Archive size={13} /></span>
                <div className="ws-main"><div className="ws-name truncate">{w.name}</div><div className="ws-sub mono truncate">{w.branch}</div></div>
                <button className="iconbtn sm" data-tip="Restore" onClick={() => void archiveWorkspace(w, false)}><RotateCcw size={13} /></button>
                <button className="iconbtn sm" data-tip="Delete" onClick={() => void removeWorkspaceFlow(w)}>×</button>
              </div>
            ))}
          </div>
        )}
      </div>
      <div className="sb-foot">
        <button className="btn ghost sm" onClick={() => openDialog({ type: "addProject" })}><FolderPlus size={14} /> Add project</button>
        <span className="grow" />
        <button className={clsx("iconbtn", showArchived && "active")} data-tip={`Archived (${archived.length})`} data-tip-pos="top" onClick={() => setShowArchived((v) => !v)}><Archive size={15} /></button>
        <button className="iconbtn" data-tip="Automations" data-tip-pos="top" onClick={() => openDialog({ type: "automations" })}><Timer size={15} /></button>
        <button className="iconbtn" data-tip="Settings" data-tip-pos="top" onClick={() => openDialog({ type: "settings" })}><Settings size={15} /></button>
      </div>
    </aside>
  );
}
