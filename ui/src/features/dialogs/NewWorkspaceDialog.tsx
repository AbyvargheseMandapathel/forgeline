import { useShallow } from "zustand/react/shallow";
import { GitBranch, Sparkles } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { AgentIcon } from "@/components/AgentIcon";
import { Dialog } from "@/components/Dialog";
import { createWorkspace } from "@/lib/actions";
import { slugify } from "@/lib/format";
import { api } from "@/lib/ipc";
import { useData } from "@/stores/data";
import { useUi } from "@/stores/ui";
import type { Branch } from "@/types";

export function NewWorkspaceDialog({ projectId, prompt: initialPrompt }: { projectId?: string; prompt?: string }) {
  const projects = useData((s) => s.projects);
  const presets = useData(useShallow((s) => s.presets.filter((p) => p.enabled)));
  const installed = useData((s) => s.installed);
  const settings = useData((s) => s.settings)!;
  const close = useUi.getState().closeDialog;
  const activeProject = useData((s) => s.workspaces.find((w) => w.id === useUi.getState().activeWorkspaceId)?.projectId);

  const [pid, setPid] = useState(projectId ?? activeProject ?? projects[0]?.id ?? "");
  const [mode, setMode] = useState<"new" | "existing">("new");
  const [name, setName] = useState("");
  const [branch, setBranch] = useState("");
  const [branchTouched, setBranchTouched] = useState(false);
  const [base, setBase] = useState("");
  const [existing, setExisting] = useState("");
  const [agent, setAgent] = useState<string>(settings.defaultAgent);
  const [prompt, setPrompt] = useState(initialPrompt ?? "");
  const [branches, setBranches] = useState<Branch[]>([]);
  const [busy, setBusy] = useState(false);
  const project = projects.find((p) => p.id === pid);

  useEffect(() => {
    if (!pid) return;
    setBase(projects.find((p) => p.id === pid)?.defaultBranch ?? "main");
    api.projectBranches(pid).then(setBranches).catch(() => setBranches([]));
  }, [pid, projects]);

  const autoBranch = useMemo(() => (name.trim() ? settings.git.branchPrefix + slugify(name) : ""), [name, settings.git.branchPrefix]);
  const free = useMemo(() => branches.filter((b) => !b.inWorktree && !b.current), [branches]);

  const submit = async () => {
    if (!pid) return;
    setBusy(true);
    const ws = await createWorkspace({
      projectId: pid,
      name: mode === "existing" ? name.trim() || existing.replace(/^origin\//, "") : name.trim() || undefined,
      branch: mode === "existing" ? existing : branchTouched && branch.trim() ? branch.trim() : undefined,
      baseBranch: base || undefined,
      existingBranch: mode === "existing",
      agentId: agent || undefined,
      prompt: prompt.trim() || undefined,
    });
    setBusy(false);
    if (ws) close();
  };

  return (
    <Dialog size="wide" title="New workspace" subtitle="An isolated git worktree with its own branch, terminal and agent." onClose={close}
      footer={<>
        <span className="hint grow">{project ? <>Created in <span className="mono">~/.forgeline/worktrees/{slugify(project.name)}</span></> : ""}</span>
        <button className="btn" onClick={close}>Cancel</button>
        <button className="btn primary" disabled={busy || !pid || (mode === "existing" && !existing)} onClick={() => void submit()}>{busy ? <span className="spinner" /> : <Sparkles size={14} />} Create workspace</button>
      </>}>
      {projects.length === 0 ? <div className="empty"><p>Add a project first.</p></div> : (
        <>
          <div className="grid2">
            <div className="field"><label>Project</label>
              <select className="select" value={pid} onChange={(e) => setPid(e.target.value)}>{projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></div>
            <div className="field"><label>Branch source</label>
              <div className="seg" style={{ alignSelf: "flex-start" }}><button className={mode === "new" ? "on" : ""} onClick={() => setMode("new")}>New branch</button><button className={mode === "existing" ? "on" : ""} onClick={() => setMode("existing")}>Existing branch</button></div></div>
          </div>

          {mode === "new" ? (
            <div className="grid2">
              <div className="field"><label>Name <span className="muted">(optional)</span></label>
                <input className="input" data-autofocus placeholder="e.g. fix login redirect — or leave blank for a random name" value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === "Enter" && !busy && void submit()} /></div>
              <div className="field"><label>Base branch</label>
                <select className="select" value={base} onChange={(e) => setBase(e.target.value)}>
                  {branches.filter((b) => !b.remote).map((b) => <option key={b.name} value={b.name}>{b.name}</option>)}
                  {!branches.some((b) => b.name === base) && <option value={base}>{base}</option>}
                </select></div>
              <div className="field" style={{ gridColumn: "1 / -1" }}><label>Branch name</label>
                <div className="row"><GitBranch size={14} className="muted" />
                  <input className="input mono" placeholder={autoBranch || `${settings.git.branchPrefix}random-name`} value={branchTouched ? branch : ""} onChange={(e) => { setBranch(e.target.value); setBranchTouched(true); }} /></div></div>
            </div>
          ) : (
            <div className="grid2">
              <div className="field" style={{ gridColumn: "1 / -1" }}><label>Branch to check out</label>
                <select className="select mono" value={existing} onChange={(e) => setExisting(e.target.value)}>
                  <option value="">Select a branch…</option>
                  {free.map((b) => <option key={(b.remote ? "r:" : "l:") + b.name} value={b.name}>{b.name}{b.remote ? "  (remote)" : ""}</option>)}
                </select>
                <div className="hint">Branches already open in another worktree can't be checked out twice.</div></div>
              <div className="field" style={{ gridColumn: "1 / -1" }}><label>Workspace name <span className="muted">(optional)</span></label>
                <input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder={existing.replace(/^origin\//, "")} /></div>
            </div>
          )}

          <div className="field"><label>Start an agent</label>
            <div className="agent-grid">
              <button type="button" className={`agent-opt ${agent === "" ? "on" : ""}`} onClick={() => setAgent("")}><AgentIcon size={22} /> <span>None</span></button>
              {presets.map((p) => (
                <button type="button" key={p.id} className={`agent-opt ${agent === p.id ? "on" : ""}`} onClick={() => setAgent(p.id)} title={installed[p.id]?.installed === false ? `${p.command} was not found on PATH` : p.command}>
                  <AgentIcon preset={p} size={22} /><span>{p.name}</span>{installed[p.id]?.installed === false && <i className="warn-dot" />}
                </button>
              ))}
            </div></div>
          {agent && (
            <div className="field"><label>Task <span className="muted">(optional prompt for the agent)</span></label>
              <textarea className="textarea" rows={4} placeholder="Describe what you want done…" value={prompt} onChange={(e) => setPrompt(e.target.value)} onKeyDown={(e) => e.key === "Enter" && (e.ctrlKey || e.metaKey) && !busy && void submit()} /></div>
          )}
        </>
      )}
    </Dialog>
  );
}
