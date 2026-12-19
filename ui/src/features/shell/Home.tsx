import { Logo } from "@/components/Logo";
import { CheckCircle2, FolderPlus, GitBranch, Plus, TriangleAlert, XCircle } from "lucide-react";
import { openUrl } from "@tauri-apps/plugin-opener";
import { AgentIcon } from "@/components/AgentIcon";
import { StatusDot, statusLabel } from "@/components/StatusDot";
import { Kbd } from "@/components/Kbd";
import { openWorkspace } from "@/lib/actions";
import { relativeTime } from "@/lib/format";
import { useData } from "@/stores/data";
import { useStatus, workspaceStatus } from "@/stores/status";
import { useUi } from "@/stores/ui";

function Check({ ok, warn, label, hint }: { ok: boolean; warn?: boolean; label: string; hint?: React.ReactNode }) {
  return (
    <div className="check-line">
      {ok ? <CheckCircle2 size={16} color="var(--ok)" /> : warn ? <TriangleAlert size={16} color="var(--warn)" /> : <XCircle size={16} color="var(--err)" />}
      <div><div style={{ fontWeight: 600 }}>{label}</div>{hint && <div className="hint">{hint}</div>}</div>
    </div>
  );
}

export function Home() {
  const projects = useData((s) => s.projects);
  const workspaces = useData((s) => s.workspaces);
  const presets = useData((s) => s.presets);
  const installed = useData((s) => s.installed);
  const info = useData((s) => s.appInfo);
  const gh = useData((s) => s.gh);
  const panes = useStatus((s) => s.panes);
  const ui = useUi.getState();

  if (projects.length === 0) {
    const agents = presets.filter((p) => installed[p.id]?.installed);
    return (
      <div className="home">
        <div className="hero">
          <Logo className="logo big" size={44} />
          <h1>Run many coding agents in parallel</h1>
          <p>Every task gets its own git worktree, branch and terminal. Review the diffs, comment, and merge — all in one place.</p>
          <div className="row" style={{ justifyContent: "center" }}>
            <button className="btn primary lg" onClick={() => ui.openDialog({ type: "addProject" })}><FolderPlus size={16} /> Add your first project</button>
          </div>
          <div className="card col" style={{ textAlign: "left", gap: 12, marginTop: 22 }}>
            <b style={{ fontSize: 12 }}>Environment</b>
            <Check ok={!!info?.gitVersion} label="Git" hint={info?.gitVersion ?? <>Required. <a onClick={() => void openUrl("https://git-scm.com/download/win")}>Install Git for Windows</a></>} />
            <Check ok={agents.length > 0} warn label="Coding agents" hint={agents.length ? agents.map((a) => a.name).join(", ") : <>None found on PATH. Install one, e.g. <span className="mono">npm i -g @anthropic-ai/claude-code</span></>} />
            <Check ok={!!gh?.authenticated} warn label="GitHub CLI" hint={gh?.authenticated ? `Signed in${gh.user ? ` as ${gh.user}` : ""}` : "Optional — enables pull request workflows (gh auth login)."} />
          </div>
        </div>
      </div>
    );
  }

  const rank = { attention: 0, review: 1, working: 2, idle: 3, exited: 4 } as const;
  const rows = workspaces.map((w) => ({ w, st: workspaceStatus(panes, w.id) })).sort((a, b) => rank[a.st] - rank[b.st] || b.w.lastOpenedAt - a.w.lastOpenedAt);
  const busy = rows.filter((r) => r.st !== "idle" && r.st !== "exited");

  return (
    <div className="home">
      <div className="home-inner">
        <div className="row"><h2 className="grow">Workspaces</h2>
          <button className="btn primary" onClick={() => ui.openDialog({ type: "newWorkspace" })}><Plus size={14} /> New workspace <Kbd chord="ctrl+shift+n" /></button></div>
        {busy.length > 0 && <div className="hint">{busy.length} workspace{busy.length > 1 ? "s" : ""} with active agents</div>}
        <div className="ws-grid">
          {rows.map(({ w, st }) => {
            const p = projects.find((x) => x.id === w.projectId);
            const agents = Object.values(panes).filter((e) => e.workspaceId === w.id && e.agent).map((e) => presets.find((x) => x.id === e.agent));
            return (
              <button key={w.id} className={`ws-card ${st}`} onClick={() => openWorkspace(w.id)}>
                <div className="row"><span className="proj-dot" style={{ background: p?.color }} /><span className="muted truncate">{p?.name}</span><span className="grow" /><StatusDot status={st} /></div>
                <div style={{ fontWeight: 650, fontSize: 14, textAlign: "left" }} className="truncate">{w.name}</div>
                <div className="row mono muted" style={{ fontSize: 11.5 }}><GitBranch size={12} /><span className="truncate">{w.branch}</span></div>
                <div className="row" style={{ marginTop: "auto" }}>
                  {agents.slice(0, 3).map((a, i) => <AgentIcon key={i} preset={a} size={18} />)}
                  <span className="grow" /><span className="hint">{st !== "idle" && st !== "exited" ? statusLabel(st) : relativeTime(w.lastOpenedAt)}</span>
                </div>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
