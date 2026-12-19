import { useShallow } from "zustand/react/shallow";
import { Clock, Pencil, Play, Plus, Trash2 } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { AgentIcon } from "@/components/AgentIcon";
import { Dialog } from "@/components/Dialog";
import { Switch } from "@/components/Switch";
import { askConfirm } from "@/lib/actions";
import { useTauriEvent } from "@/lib/events";
import { relativeTime } from "@/lib/format";
import { useDebounced } from "@/lib/hooks";
import { api } from "@/lib/ipc";
import { useData } from "@/stores/data";
import { toast, toastError } from "@/stores/toasts";
import { useUi } from "@/stores/ui";
import type { Automation, AutomationRun, CronPreview } from "@/types";

const PRESETS: { label: string; cron: string }[] = [
  { label: "Every hour", cron: "0 * * * *" }, { label: "Daily 9:00", cron: "0 9 * * *" }, { label: "Weekdays 9:00", cron: "0 9 * * 1-5" }, { label: "Mondays 10:00", cron: "0 10 * * 1" }, { label: "Every 15 min", cron: "*/15 * * * *" },
];

function blank(projectId: string, agentId: string): Automation {
  return { id: "", name: "", projectId, agentId, prompt: "", cron: "0 9 * * 1-5", enabled: true, lastRunAt: null, nextRunAt: null, createdAt: 0 };
}

export function AutomationsDialog() {
  const close = useUi.getState().closeDialog;
  const projects = useData((s) => s.projects);
  const presets = useData((s) => s.presets);
  const defaultAgent = useData((s) => s.settings?.defaultAgent ?? "claude");
  const [list, setList] = useState<Automation[] | null>(null);
  const [edit, setEdit] = useState<Automation | null>(null);
  const [runs, setRuns] = useState<Record<string, AutomationRun[]>>({});
  const load = useCallback(() => api.automationList().then(setList).catch((e) => toastError("Couldn't load automations", e)), []);
  useEffect(() => void load(), [load]);
  useTauriEvent("automations:changed", () => void load());

  const toggleRuns = async (id: string) => {
    if (runs[id]) return setRuns((r) => { const n = { ...r }; delete n[id]; return n; });
    setRuns((r) => ({ ...r, [id]: [] }));
    const rs = await api.automationRuns(id);
    setRuns((r) => ({ ...r, [id]: rs }));
  };

  return (
    <Dialog size="wide" title="Automations" subtitle="Launch an agent in a fresh workspace on a schedule — while Forgeline is running." onClose={close}
      footer={<button className="btn primary" disabled={!projects.length} onClick={() => setEdit(blank(projects[0].id, defaultAgent))}><Plus size={14} /> New automation</button>}>
      {edit ? <Editor a={edit} onCancel={() => setEdit(null)} onSaved={() => { setEdit(null); void load(); }} /> : !list ? <span className="spinner" /> : list.length === 0 ? (
        <div className="empty"><div className="ico"><Clock size={20} /></div><h3>No automations</h3><p>Schedule recurring work like dependency updates, triage, or test-failure sweeps. Each run gets its own isolated worktree.</p></div>
      ) : list.map((a) => {
        const p = presets.find((x) => x.id === a.agentId);
        const proj = projects.find((x) => x.id === a.projectId);
        return (
          <div key={a.id} className="card col" style={{ gap: 8 }}>
            <div className="row">
              <AgentIcon preset={p} size={26} />
              <div className="grow"><div style={{ fontWeight: 650 }}>{a.name}</div><div className="muted" style={{ fontSize: 11.5 }}>{proj?.name ?? "missing project"} · {p?.name ?? a.agentId} · <span className="mono">{a.cron}</span></div></div>
              <Switch checked={a.enabled} onChange={async (v) => { try { await api.automationSave({ ...a, enabled: v }); void load(); } catch (e) { toastError("Couldn't update", e); } }} />
              <button className="iconbtn" data-tip="Run now" onClick={async () => { try { const r = await api.automationRunNow(a.id); r.ok ? toast.success("Automation started") : toast.error("Run failed", r.message); void load(); } catch (e) { toastError("Run failed", e); } }}><Play size={14} /></button>
              <button className="iconbtn" data-tip="Edit" onClick={() => setEdit(a)}><Pencil size={14} /></button>
              <button className="iconbtn" data-tip="Delete" onClick={async () => { if (await askConfirm(`Delete “${a.name}”?`, undefined, true, "Delete")) { await api.automationDelete(a.id); void load(); } }}><Trash2 size={14} /></button>
            </div>
            <div className="hint selectable" style={{ whiteSpace: "pre-wrap", maxHeight: 54, overflow: "hidden" }}>{a.prompt}</div>
            <div className="row hint">
              <span>{a.enabled ? (a.nextRunAt ? `Next run ${new Date(a.nextRunAt).toLocaleString()}` : "Scheduling…") : "Paused"}</span><span className="grow" />
              {a.lastRunAt && <span>Last run {relativeTime(a.lastRunAt)}</span>}
              <button className="btn sm ghost" onClick={() => void toggleRuns(a.id)}>{runs[a.id] ? "Hide history" : "History"}</button>
            </div>
            {runs[a.id] && (runs[a.id].length === 0 ? <div className="hint">No runs yet.</div> : runs[a.id].map((r) => (
              <div key={r.id} className="row hint"><span className={`badge ${r.ok ? "ok" : "err"}`}>{r.ok ? "ok" : "failed"}</span><span>{new Date(r.startedAt).toLocaleString()}</span><span className="truncate grow">{r.message}</span></div>
            )))}
          </div>
        );
      })}
    </Dialog>
  );
}

function Editor({ a, onCancel, onSaved }: { a: Automation; onCancel: () => void; onSaved: () => void }) {
  const projects = useData((s) => s.projects);
  const presets = useData(useShallow((s) => s.presets.filter((p) => p.enabled)));
  const [v, setV] = useState(a);
  const [prev, setPrev] = useState<CronPreview | null>(null);
  const dc = useDebounced(v.cron, 200);
  useEffect(() => { api.cronPreview(dc).then(setPrev).catch(() => setPrev(null)); }, [dc]);
  const save = async () => {
    try { await api.automationSave(v); onSaved(); } catch (e) { toastError("Couldn't save automation", e); }
  };
  return (
    <div className="col" style={{ gap: 12 }}>
      <div className="grid2">
        <div className="field"><label>Name</label><input className="input" data-autofocus value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} placeholder="Dependency update sweep" /></div>
        <div className="field"><label>Project</label><select className="select" value={v.projectId} onChange={(e) => setV({ ...v, projectId: e.target.value })}>{projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></div>
        <div className="field"><label>Agent</label><select className="select" value={v.agentId} onChange={(e) => setV({ ...v, agentId: e.target.value })}>{presets.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></div>
        <div className="field"><label>Schedule (cron)</label><input className="input mono" value={v.cron} onChange={(e) => setV({ ...v, cron: e.target.value })} /></div>
      </div>
      <div className="row" style={{ flexWrap: "wrap", gap: 6 }}>{PRESETS.map((p) => <button key={p.cron} className="btn sm" onClick={() => setV({ ...v, cron: p.cron })}>{p.label}</button>)}</div>
      {prev && (prev.valid ? <div className="hint"><b>{prev.description}</b> — next: {prev.next.map((t) => new Date(t).toLocaleString()).join("  ·  ")}</div> : <div className="error-text">{prev.error}</div>)}
      <div className="field"><label>Prompt</label><textarea className="textarea" rows={5} value={v.prompt} onChange={(e) => setV({ ...v, prompt: e.target.value })} placeholder="What should the agent do each run?" /></div>
      <div className="row" style={{ justifyContent: "flex-end" }}><button className="btn" onClick={onCancel}>Cancel</button><button className="btn primary" disabled={!v.name.trim() || !v.prompt.trim() || prev?.valid === false} onClick={() => void save()}>Save automation</button></div>
    </div>
  );
}
