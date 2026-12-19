import { CheckCircle2, CircleDashed, ExternalLink, GitMerge, GitPullRequest, MessageSquare, Send, XCircle } from "lucide-react";
import { openUrl } from "@tauri-apps/plugin-opener";
import { useEffect, useState } from "react";
import { askConfirm, sendToTerminal, targetTerminal } from "@/lib/actions";
import { useInterval } from "@/lib/hooks";
import { api, errorMessage } from "@/lib/ipc";
import { useData } from "@/stores/data";
import { useGit } from "@/stores/git";
import { toast, toastError } from "@/stores/toasts";
import type { Check, Workspace } from "@/types";

function checkIcon(c: Check) {
  const s = c.state;
  if (["success", "neutral", "skipped"].includes(s)) return <CheckCircle2 size={14} color="var(--ok)" />;
  if (["failure", "error", "timed_out", "cancelled", "action_required", "startup_failure"].includes(s)) return <XCircle size={14} color="var(--err)" />;
  return <CircleDashed size={14} color="var(--warn)" className="spin" />;
}

export function PrPanel({ ws }: { ws: Workspace }) {
  const gh = useData((s) => s.gh);
  const pr = useGit((s) => s.pr[ws.id]);
  const git = useGit((s) => s.status[ws.id]);
  const [busy, setBusy] = useState<string | null>(null);
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [draft, setDraft] = useState(false);
  const [method, setMethod] = useState("squash");
  const [delBranch, setDelBranch] = useState(true);
  const refresh = () => useGit.getState().refreshPr(ws.id);

  useEffect(() => { void refresh(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [ws.id]);
  useInterval(() => void refresh(), gh?.authenticated ? 30000 : null);
  useEffect(() => {
    if (pr === null && !title) {
      void api.gitLog(ws.id, 1, true).then((l) => {
        if (l[0]) { setTitle(l[0].subject); setBody(l[0].body); } else setTitle(ws.name);
      }).catch(() => setTitle(ws.name));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pr, ws.id]);

  const run = async (label: string, fn: () => Promise<unknown>, ok?: string) => {
    setBusy(label);
    try { await fn(); if (ok) toast.success(ok); await refresh(); await useData.getState().refreshWorkspaces(); } catch (e) { toastError(`${label} failed`, e); } finally { setBusy(null); }
  };

  if (!gh) return <div className="panel-pad"><span className="spinner" /></div>;
  if (!gh.installed) return <div className="empty"><div className="ico"><GitPullRequest size={20} /></div><h3>GitHub CLI not found</h3><p>Install <b>gh</b> (<span className="mono">winget install GitHub.cli</span>) to create and merge pull requests from Forgeline.</p><button className="btn" onClick={() => void openUrl("https://cli.github.com/")}>Get GitHub CLI</button></div>;
  if (!gh.authenticated) return <div className="empty"><div className="ico"><GitPullRequest size={20} /></div><h3>Sign in to GitHub</h3><p>Run <span className="mono">gh auth login</span> in a terminal, then come back.</p><button className="btn" onClick={() => void useData.getState().init()}>I've signed in</button></div>;
  if (pr === undefined) return <div className="panel-pad"><div className="skeleton" style={{ height: 60 }} /></div>;

  if (pr === null) {
    const unpushed = !git?.upstream || git.ahead > 0;
    return (
      <div className="panel-pad col" style={{ gap: 12 }}>
        <div className="row"><GitPullRequest size={16} className="muted" /><b>Open a pull request</b></div>
        <div className="hint">From <span className="mono">{ws.branch}</span> into <span className="mono">{ws.baseBranch}</span>{unpushed && " — the branch will be pushed first."}</div>
        <div className="field"><label>Title</label><input className="input" value={title} onChange={(e) => setTitle(e.target.value)} /></div>
        <div className="field"><label>Description</label><textarea className="textarea" rows={6} value={body} onChange={(e) => setBody(e.target.value)} placeholder="What changed and why?" /></div>
        <label className="row hint" style={{ cursor: "pointer" }}><input type="checkbox" checked={draft} onChange={(e) => setDraft(e.target.checked)} /> Create as draft</label>
        <button className="btn primary" disabled={!title.trim() || !!busy} onClick={() => void run("Create PR", async () => { const url = await api.ghPrCreate(ws.id, title.trim(), body, draft); void openUrl(url).catch(() => {}); }, "Pull request created")}>
          {busy ? <span className="spinner" /> : <GitPullRequest size={14} />} Create pull request
        </button>
      </div>
    );
  }

  const failing = pr.checks.filter((c) => ["failure", "error", "timed_out", "cancelled"].includes(c.state)).length;
  const pending = pr.checks.filter((c) => !["success", "neutral", "skipped", "failure", "error", "timed_out", "cancelled", "action_required"].includes(c.state)).length;
  const open = pr.state === "OPEN";

  return (
    <div className="panel-scroll">
      <div className="panel-pad col" style={{ gap: 10 }}>
        <div className="row" style={{ alignItems: "flex-start" }}>
          <GitPullRequest size={16} color={pr.state === "MERGED" ? "var(--accent)" : open ? "var(--ok)" : "var(--err)"} style={{ marginTop: 2 }} />
          <div className="grow"><div style={{ fontWeight: 650 }}>{pr.title}</div><div className="muted mono" style={{ fontSize: 11.5 }}>#{pr.number} · {pr.head} → {pr.base}</div></div>
          <button className="iconbtn" onClick={() => void openUrl(pr.url)} data-tip="Open on GitHub" data-tip-pos="bottom-end"><ExternalLink size={14} /></button>
        </div>
        <div className="row" style={{ flexWrap: "wrap", gap: 6 }}>
          <span className={`badge ${pr.state === "OPEN" ? "ok" : pr.state === "MERGED" ? "accent" : "err"}`}>{pr.isDraft ? "Draft" : pr.state.toLowerCase()}</span>
          {pr.reviewDecision && <span className={`badge ${pr.reviewDecision === "APPROVED" ? "ok" : "warn"}`}>{pr.reviewDecision.replace(/_/g, " ").toLowerCase()}</span>}
          {pr.mergeable === "CONFLICTING" && <span className="badge err">merge conflicts</span>}
          <span className="badge mono"><b style={{ color: "var(--ok)" }}>+{pr.additions}</b> <b style={{ color: "var(--err)" }}>−{pr.deletions}</b></span>
        </div>

        {pr.checks.length > 0 && (
          <div className="card" style={{ padding: 10 }}>
            <div className="row" style={{ marginBottom: 6 }}><b style={{ fontSize: 12 }}>Checks</b><span className="grow" />
              <span className="muted" style={{ fontSize: 11.5 }}>{failing ? `${failing} failing` : pending ? `${pending} running` : "all passing"}</span></div>
            {pr.checks.map((c, i) => (
              <div key={i} className="check-row" onClick={() => c.link && void openUrl(c.link)}>{checkIcon(c)}<span className="truncate">{c.name}</span><span className="muted" style={{ fontSize: 11 }}>{c.workflow}</span></div>
            ))}
          </div>
        )}

        <div className="row" style={{ flexWrap: "wrap" }}>
          <button className="btn sm" disabled={!!busy} onClick={() => void run("Comments", async () => {
            const cs = await api.ghPrComments(ws.id);
            if (!cs.length) return toast.info("No comments on this PR yet");
            const t = targetTerminal(ws.id);
            if (!t) return toast.info("No terminal to send to", "Start an agent first.");
            await sendToTerminal(t, "Please address these pull request comments:\n\n" + cs.map((c) => `- @${c.author}: ${c.body.trim()}`).join("\n"));
            toast.success("Sent PR comments to agent");
          })}><MessageSquare size={13} /> Send comments to agent</button>
          {pr.checks.length > 0 && failing > 0 && <button className="btn sm" onClick={() => { const t = targetTerminal(ws.id); if (t) void sendToTerminal(t, `CI is failing on PR #${pr.number}: ${pr.checks.filter((c) => ["failure", "error", "timed_out"].includes(c.state)).map((c) => c.name).join(", ")}. Please investigate and fix.`).then(() => toast.success("Sent to agent")); else toast.info("No terminal to send to"); }}><Send size={13} /> Ask agent to fix CI</button>}
        </div>

        {open && (
          <div className="card col" style={{ gap: 10, padding: 12 }}>
            {pr.isDraft ? (
              <button className="btn" disabled={!!busy} onClick={() => void run("Ready", () => api.ghPrReady(ws.id), "Marked ready for review")}>Mark ready for review</button>
            ) : (
              <>
                <div className="row"><select className="select" value={method} onChange={(e) => setMethod(e.target.value)}><option value="squash">Squash and merge</option><option value="merge">Create a merge commit</option><option value="rebase">Rebase and merge</option></select></div>
                <label className="row hint" style={{ cursor: "pointer" }}><input type="checkbox" checked={delBranch} onChange={(e) => setDelBranch(e.target.checked)} /> Delete branch after merge</label>
                <button className="btn primary" disabled={!!busy || pr.mergeable === "CONFLICTING"} onClick={async () => {
                  if (failing && !(await askConfirm("Checks are failing", "Merge anyway?", true, "Merge"))) return;
                  void run("Merge", () => api.ghPrMerge(ws.id, method, delBranch, false), "Merged");
                }}>{busy === "Merge" ? <span className="spinner" /> : <GitMerge size={14} />} Merge pull request</button>
                <button className="btn sm ghost" disabled={!!busy} onClick={() => void run("Auto-merge", () => api.ghPrMerge(ws.id, method, delBranch, true), "Auto-merge enabled")}>Enable auto-merge</button>
              </>
            )}
            <button className="btn sm ghost danger" disabled={!!busy} onClick={async () => { if (await askConfirm("Close this pull request?", undefined, true, "Close PR")) void run("Close", () => api.ghPrClose(ws.id), "Closed"); }}>Close pull request</button>
          </div>
        )}
        {pr.body && <div className="card selectable" style={{ whiteSpace: "pre-wrap", fontSize: 12.5, lineHeight: 1.5, maxHeight: 220, overflow: "auto" }}>{pr.body}</div>}
        {!open && <div className="hint">{errorMessage("")}</div>}
      </div>
    </div>
  );
}
