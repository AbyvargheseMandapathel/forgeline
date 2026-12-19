import { useShallow } from "zustand/react/shallow";
import { open } from "@tauri-apps/plugin-dialog";
import { useEffect, useState } from "react";
import { Dialog } from "@/components/Dialog";
import { AgentIcon } from "@/components/AgentIcon";
import { Switch } from "@/components/Switch";
import { newAgent } from "@/lib/actions";
import { api } from "@/lib/ipc";
import { useData, selectWorkspace, selectProject } from "@/stores/data";
import { useLayouts } from "@/stores/layouts";
import { toast, toastError } from "@/stores/toasts";
import { useUi } from "@/stores/ui";
import type { ProjectConfig } from "@/types";

export function RenameWorkspaceDialog({ id }: { id: string }) {
  const ws = useData(selectWorkspace(id));
  const close = useUi.getState().closeDialog;
  const [name, setName] = useState(ws?.name ?? "");
  const [branch, setBranch] = useState(ws?.branch ?? "");
  const [note, setNote] = useState(ws?.note ?? "");
  const [busy, setBusy] = useState(false);
  if (!ws) return null;
  const save = async () => {
    setBusy(true);
    try {
      const updated = await api.workspaceRename(id, name, ws.kind === "worktree" && branch !== ws.branch ? branch : undefined);
      if ((note || null) !== ws.note) await api.workspaceUpdate({ ...updated, note: note.trim() || null });
      await useData.getState().refreshWorkspaces();
      close();
    } catch (e) { toastError("Couldn't rename", e); } finally { setBusy(false); }
  };
  return (
    <Dialog title="Rename workspace" onClose={close} footer={<><button className="btn" onClick={close}>Cancel</button><button className="btn primary" disabled={!name.trim() || busy} onClick={() => void save()}>Save</button></>}>
      <div className="field"><label>Name</label><input className="input" data-autofocus value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === "Enter" && void save()} /></div>
      <div className="field"><label>Branch</label><input className="input mono" value={branch} disabled={ws.kind === "main"} onChange={(e) => setBranch(e.target.value)} />
        <div className="hint">{ws.kind === "main" ? "The main checkout's branch is changed with git checkout." : "Renames the git branch locally. Push and update any open PR separately."}</div></div>
      <div className="field"><label>Note</label><input className="input" value={note} onChange={(e) => setNote(e.target.value)} placeholder="What is this workspace for?" /></div>
    </Dialog>
  );
}

export function DeleteWorkspaceDialog({ id }: { id: string }) {
  const ws = useData(selectWorkspace(id));
  const settings = useData((s) => s.settings)!;
  const close = useUi.getState().closeDialog;
  const [delBranch, setDelBranch] = useState(settings.git.deleteBranchOnRemove);
  const [force, setForce] = useState(false);
  const [teardown, setTeardown] = useState(true);
  const [dirty, setDirty] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { api.gitStatus(id).then((s) => setDirty(s.files.length)).catch(() => setDirty(null)); }, [id]);
  if (!ws) return null;
  const go = async () => {
    setBusy(true);
    try {
      const warnings = await api.workspaceDelete(id, { deleteBranch: delBranch, force, runTeardown: teardown });
      useLayouts.getState().forget(id);
      if (useUi.getState().activeWorkspaceId === id) useUi.getState().select(null, { history: false });
      await useData.getState().refreshWorkspaces();
      warnings.forEach((w) => toast.warning("Cleanup warning", w));
      toast.success("Workspace deleted", ws.name);
      close();
    } catch (e) { toastError("Couldn't delete workspace", e); setForce(true); } finally { setBusy(false); }
  };
  return (
    <Dialog title={`Delete “${ws.name}”?`} onClose={close} footer={<><button className="btn" onClick={close}>Cancel</button><button className="btn danger" disabled={busy} data-autofocus onClick={() => void go()}>{busy ? <span className="spinner" /> : null}Delete workspace</button></>}>
      <div className="dim" style={{ lineHeight: 1.5 }}>Closes its terminals and removes the worktree folder <span className="mono">{ws.path}</span>.</div>
      {dirty ? <div className="callout warn">{dirty} uncommitted change{dirty > 1 ? "s" : ""} will be lost.</div> : null}
      <label className="row"><Switch checked={delBranch} onChange={setDelBranch} /> <span>Also delete branch <span className="mono">{ws.branch}</span></span></label>
      <label className="row"><Switch checked={teardown} onChange={setTeardown} /> <span>Run teardown scripts from <span className="mono">.forgeline/config.json</span></span></label>
      <label className="row"><Switch checked={force} onChange={setForce} /> <span>Force removal (even with changes or locked files)</span></label>
    </Dialog>
  );
}

export function RemoveProjectDialog({ id }: { id: string }) {
  const project = useData(selectProject(id));
  const count = useData((s) => s.workspaces.filter((w) => w.projectId === id && w.kind === "worktree").length);
  const close = useUi.getState().closeDialog;
  const [del, setDel] = useState(false);
  const [busy, setBusy] = useState(false);
  if (!project) return null;
  const go = async () => {
    setBusy(true);
    try {
      const ids = useData.getState().workspaces.filter((w) => w.projectId === id).map((w) => w.id);
      await api.projectRemove(id, del);
      ids.forEach((w) => useLayouts.getState().forget(w));
      const active = useUi.getState().activeWorkspaceId;
      if (active && ids.includes(active)) useUi.getState().select(null, { history: false });
      await useData.getState().refreshWorkspaces();
      toast.success("Project removed", project.name);
      close();
    } catch (e) { toastError("Couldn't remove project", e); } finally { setBusy(false); }
  };
  return (
    <Dialog title={`Remove “${project.name}”?`} onClose={close} footer={<><button className="btn" onClick={close}>Cancel</button><button className="btn danger" disabled={busy} onClick={() => void go()}>Remove project</button></>}>
      <div className="dim" style={{ lineHeight: 1.5 }}>The repository at <span className="mono">{project.path}</span> is <b>never</b> deleted — it's only removed from Forgeline.</div>
      {count > 0 && <label className="row"><Switch checked={del} onChange={setDel} /> <span>Also delete its {count} worktree folder{count > 1 ? "s" : ""}</span></label>}
    </Dialog>
  );
}

export function ProjectSettingsDialog({ id }: { id: string }) {
  const project = useData(selectProject(id));
  const close = useUi.getState().closeDialog;
  const [name, setName] = useState(project?.name ?? "");
  const [color, setColor] = useState(project?.color ?? "#ff7a2f");
  const [base, setBase] = useState(project?.defaultBranch ?? "main");
  const [root, setRoot] = useState(project?.worktreeRoot ?? "");
  const [cfg, setCfg] = useState<ProjectConfig | null>(null);
  useEffect(() => { api.projectConfig(id).then(setCfg).catch(() => setCfg({ setup: [], teardown: [], run: [] })); }, [id]);
  if (!project) return null;
  const save = async () => {
    try {
      await api.projectUpdate({ ...project, name: name.trim() || project.name, color, defaultBranch: base.trim() || project.defaultBranch, worktreeRoot: root.trim() || null });
      await useData.getState().refreshWorkspaces();
      close();
    } catch (e) { toastError("Couldn't save", e); }
  };
  const colors = ["#ff7a2f", "#f472b6", "#34d399", "#fbbf24", "#60a5fa", "#fb7185", "#a78bfa", "#2dd4bf", "#fb923c", "#4ade80"];
  return (
    <Dialog title="Project settings" subtitle={project.path} onClose={close} footer={<><button className="btn" onClick={close}>Cancel</button><button className="btn primary" onClick={() => void save()}>Save</button></>}>
      <div className="grid2">
        <div className="field"><label>Name</label><input className="input" data-autofocus value={name} onChange={(e) => setName(e.target.value)} /></div>
        <div className="field"><label>Default base branch</label><input className="input mono" value={base} onChange={(e) => setBase(e.target.value)} /></div>
      </div>
      <div className="field"><label>Color</label><div className="row" style={{ flexWrap: "wrap" }}>{colors.map((c) => <button key={c} className={`swatch ${c === color ? "on" : ""}`} style={{ background: c }} onClick={() => setColor(c)} aria-label={c} />)}</div></div>
      <div className="field"><label>Worktree folder <span className="muted">(optional)</span></label>
        <div className="row"><input className="input mono" value={root} onChange={(e) => setRoot(e.target.value)} placeholder="~/.forgeline/worktrees/…" />
          <button className="btn" onClick={async () => { const r = await open({ directory: true }); if (typeof r === "string") setRoot(r); }}>Browse…</button></div></div>
      <div className="field"><label>Scripts <span className="muted">(from .forgeline/config.json)</span></label>
        {cfg && (cfg.setup.length + cfg.teardown.length + cfg.run.length === 0 ? <div className="hint">No scripts. Add <span className="mono">{`{ "setup": ["npm install"], "teardown": [], "run": ["npm run dev"] }`}</span> to <span className="mono">.forgeline/config.json</span> in the repo — setup runs in each new workspace.</div> : (
          <div className="card mono" style={{ fontSize: 11.5, lineHeight: 1.6 }}>
            {cfg.setup.map((c, i) => <div key={"s" + i}><span className="badge">setup</span> {c}</div>)}
            {cfg.teardown.map((c, i) => <div key={"t" + i}><span className="badge">teardown</span> {c}</div>)}
            {cfg.run.map((c, i) => <div key={"r" + i}><span className="badge">run</span> {c}</div>)}
          </div>))}</div>
    </Dialog>
  );
}

export function NewAgentDialog({ workspaceId }: { workspaceId: string }) {
  const presets = useData(useShallow((s) => s.presets.filter((p) => p.enabled)));
  const installed = useData((s) => s.installed);
  const def = useData((s) => s.settings?.defaultAgent ?? "claude");
  const close = useUi.getState().closeDialog;
  const [agent, setAgent] = useState(def);
  const [prompt, setPrompt] = useState("");
  const [split, setSplit] = useState<"row" | "col" | "">("");
  const go = () => { close(); void newAgent(agent, prompt.trim() || undefined, workspaceId, split || undefined); };
  return (
    <Dialog title="Start an agent" onClose={close} footer={<><button className="btn" onClick={close}>Cancel</button><button className="btn primary" onClick={go}>Start</button></>}>
      <div className="agent-grid">{presets.map((p) => (
        <button key={p.id} className={`agent-opt ${agent === p.id ? "on" : ""}`} onClick={() => setAgent(p.id)}><AgentIcon preset={p} size={22} /><span>{p.name}</span>{installed[p.id]?.installed === false && <i className="warn-dot" />}</button>))}</div>
      <div className="field"><label>Prompt <span className="muted">(optional)</span></label>
        <textarea className="textarea" data-autofocus rows={4} value={prompt} onChange={(e) => setPrompt(e.target.value)} placeholder="What should the agent do?" onKeyDown={(e) => e.key === "Enter" && (e.ctrlKey || e.metaKey) && go()} /></div>
      <div className="field"><label>Placement</label><div className="seg" style={{ alignSelf: "flex-start" }}>
        <button className={split === "" ? "on" : ""} onClick={() => setSplit("")}>Auto</button><button className={split === "row" ? "on" : ""} onClick={() => setSplit("row")}>Split right</button><button className={split === "col" ? "on" : ""} onClick={() => setSplit("col")}>Split down</button></div></div>
    </Dialog>
  );
}
