import clsx from "clsx";
import { ArrowDown, ArrowUp, ChevronDown, Minus, MessageSquare, Plus, RefreshCw, Send, Undo2 } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { openContextMenu, openDropdown } from "@/components/Menu";
import { askConfirm, copyText, openDiff, openFile, sendReviewToAgent } from "@/lib/actions";
import { basename, dirname } from "@/lib/format";
import { api } from "@/lib/ipc";
import { useComments } from "@/stores/comments";
import { useGit } from "@/stores/git";
import { toast, toastError } from "@/stores/toasts";
import type { FileChange, Workspace } from "@/types";

const LETTER: Record<string, { c: string; t: string }> = {
  M: { c: "var(--warn)", t: "Modified" }, A: { c: "var(--ok)", t: "Added" }, D: { c: "var(--err)", t: "Deleted" },
  R: { c: "var(--info)", t: "Renamed" }, C: { c: "var(--info)", t: "Copied" }, "?": { c: "var(--ok)", t: "Untracked" }, U: { c: "var(--err)", t: "Conflict" }, T: { c: "var(--warn)", t: "Type changed" },
};

function Row({ ws, f, staged }: { ws: Workspace; f: FileChange; staged: boolean }) {
  const letter = f.conflicted ? "U" : staged ? f.index : f.untracked ? "?" : f.worktree;
  const meta = LETTER[letter] ?? LETTER.M;
  const refresh = useGit.getState().refresh;
  const done = async (p: Promise<unknown>, err: string) => {
    try { await p; await refresh(ws.id); useGit.getState().bump(ws.id); } catch (e) { toastError(err, e); }
  };
  const toggle = () => done(staged ? api.gitUnstage(ws.id, [f.path]) : api.gitStage(ws.id, [f.path]), staged ? "Couldn't unstage" : "Couldn't stage");
  const discard = async () => {
    if (!(await askConfirm(`Discard changes to ${basename(f.path)}?`, f.untracked ? "This untracked file will be deleted." : "Your edits to this file will be lost.", true, "Discard"))) return;
    await done(api.gitDiscard(ws.id, f.untracked ? [] : [f.path], f.untracked ? [f.path] : []), "Couldn't discard");
  };
  return (
    <div className="chg-row" onClick={() => openDiff(f.path, staged ? "staged" : "unstaged", f.untracked, ws.id)}
      onContextMenu={(e) => openContextMenu(e, [
        { label: "Open diff", onClick: () => openDiff(f.path, staged ? "staged" : "unstaged", f.untracked, ws.id) },
        { label: "Open file", onClick: () => openFile(f.path, undefined, ws.id) },
        { label: "Open in editor", onClick: () => void api.openInEditor(ws.id, f.path).catch((x) => toastError("Couldn't open editor", x)) },
        { label: "Reveal in Explorer", onClick: () => void api.revealInExplorer(ws.id, f.path) },
        { label: "Copy path", onClick: () => void copyText(f.path) },
        { type: "sep" },
        { label: staged ? "Unstage" : "Stage", onClick: () => void toggle() },
        ...(!staged ? [{ label: "Discard changes", danger: true, onClick: () => void discard() }] : []),
      ])}>
      <span className="chg-letter" style={{ color: meta.c }} title={meta.t}>{letter}</span>
      <span className="chg-name truncate">{basename(f.path)}</span>
      <span className="chg-dir truncate muted">{f.origPath ? `${f.origPath} → ` : ""}{dirname(f.path)}</span>
      <span className="chg-actions">
        {!staged && !f.conflicted && <button className="iconbtn sm" data-tip="Discard" onClick={(e) => { e.stopPropagation(); void discard(); }}><Undo2 size={13} /></button>}
        <button className="iconbtn sm" data-tip={staged ? "Unstage" : "Stage"} onClick={(e) => { e.stopPropagation(); void toggle(); }}>{staged ? <Minus size={14} /> : <Plus size={14} />}</button>
      </span>
    </div>
  );
}

export function ChangesPanel({ ws }: { ws: Workspace }) {
  const st = useGit((s) => s.status[ws.id]);
  const err = useGit((s) => s.errors[ws.id]);
  const branchFiles = useGit((s) => s.branchFiles[ws.id]);
  const comments = useComments((s) => s.byWs[ws.id]);
  const [view, setView] = useState<"working" | "branch">("working");
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const refresh = useGit.getState().refresh;

  useEffect(() => {
    void refresh(ws.id);
    void useComments.getState().load(ws.id);
  }, [ws.id, refresh]);
  useEffect(() => { if (view === "branch") void useGit.getState().refreshBranch(ws.id); }, [view, ws.id, st?.head]);

  const staged = useMemo(() => (st?.files ?? []).filter((f) => f.staged && !f.conflicted), [st]);
  const unstaged = useMemo(() => (st?.files ?? []).filter((f) => (f.unstaged || f.conflicted) && !(f.staged && !f.unstaged)), [st]);
  const openComments = (comments ?? []).filter((c) => !c.resolved);

  const run = async (label: string, fn: () => Promise<unknown>, ok?: string) => {
    setBusy(label);
    try {
      const r = await fn();
      if (ok) toast.success(ok, typeof r === "string" && r.length < 160 ? r : undefined);
      await refresh(ws.id);
      useGit.getState().bump(ws.id);
    } catch (e) {
      toastError(`${label} failed`, e);
    } finally {
      setBusy(null);
    }
  };

  const commit = async (alsoPush = false, amend = false) => {
    const hasStaged = staged.length > 0;
    if (!hasStaged && !amend && unstaged.length === 0) return toast.info("Nothing to commit");
    if (!msg.trim() && !amend) return toast.info("Write a commit message first");
    await run("Commit", async () => {
      const sha = await api.gitCommit(ws.id, msg.trim(), amend, !hasStaged);
      setMsg("");
      if (alsoPush) await api.gitPush(ws.id, amend);
      return sha;
    }, alsoPush ? "Committed and pushed" : amend ? "Amended" : "Committed");
  };

  if (!st) return <div className="panel-pad">{err ? <span className="error-text">{err}</span> : <div className="col"><div className="skeleton" style={{ height: 18 }} /><div className="skeleton" style={{ height: 18 }} /></div>}</div>;

  return (
    <div className="panel-col">
      <div className="sync-bar">
        <span className="mono truncate grow" title={st.upstream ?? "no upstream"}>{st.branch}{st.upstream ? "" : " · not pushed"}</span>
        <button className="iconbtn sm" data-tip="Fetch" disabled={!!busy} onClick={() => void run("Fetch", () => api.gitFetch(ws.id), "Fetched")}><RefreshCw size={13} className={clsx(busy === "Fetch" && "spin")} /></button>
        <button className="btn sm" disabled={!!busy} onClick={(e) => openDropdown(e.currentTarget, [
          { label: "Pull (merge)", onClick: () => void run("Pull", () => api.gitPull(ws.id, false), "Pulled") },
          { label: "Pull (rebase)", onClick: () => void run("Pull", () => api.gitPull(ws.id, true), "Pulled") },
          { type: "sep" },
          { label: `Merge ${ws.baseBranch} into branch`, onClick: () => void run("Merge", () => api.gitIntegrate(ws.id, false), "Merged") },
          { label: `Rebase onto ${ws.baseBranch}`, onClick: () => void run("Rebase", () => api.gitIntegrate(ws.id, true), "Rebased") },
          { label: "Abort merge / rebase", onClick: () => void run("Abort", () => api.gitAbort(ws.id)) },
        ])}><ArrowDown size={13} />{st.behind > 0 ? st.behind : "Pull"}<ChevronDown size={11} /></button>
        <button className="btn sm" disabled={!!busy || (st.ahead === 0 && !!st.upstream)} onClick={() => void run("Push", () => api.gitPush(ws.id), "Pushed")}><ArrowUp size={13} />{st.ahead > 0 ? st.ahead : "Push"}</button>
      </div>

      <div className="seg" style={{ margin: "0 10px 8px", alignSelf: "stretch" }}>
        <button className={clsx(view === "working" && "on")} style={{ flex: 1, justifyContent: "center" }} onClick={() => setView("working")}>Working tree {st.files.length > 0 && <span className="badge">{st.files.length}</span>}</button>
        <button className={clsx(view === "branch" && "on")} style={{ flex: 1, justifyContent: "center" }} onClick={() => setView("branch")}>vs {ws.baseBranch}</button>
      </div>

      <div className="panel-scroll">
        {view === "working" ? (
          st.files.length === 0 ? (
            <div className="empty"><div className="ico">✓</div><h3>Working tree clean</h3><p>Changes made by agents and in your terminals show up here instantly.</p></div>
          ) : (
            <>
              {staged.length > 0 && (
                <section>
                  <div className="sec-head"><span>Staged</span><span className="badge">{staged.length}</span><span className="grow" />
                    <button className="btn sm ghost" onClick={() => void run("Unstage", () => api.gitUnstageAll(ws.id))}>Unstage all</button></div>
                  {staged.map((f) => <Row key={`s-${f.path}`} ws={ws} f={f} staged />)}
                </section>
              )}
              {unstaged.length > 0 && (
                <section>
                  <div className="sec-head"><span>Changes</span><span className="badge">{unstaged.length}</span><span className="grow" />
                    <button className="btn sm ghost" onClick={() => void run("Stage", () => api.gitStageAll(ws.id))}>Stage all</button></div>
                  {unstaged.map((f) => <Row key={`u-${f.path}`} ws={ws} f={f} staged={false} />)}
                </section>
              )}
            </>
          )
        ) : !branchFiles ? (
          <div className="panel-pad"><span className="spinner" /></div>
        ) : branchFiles.length === 0 ? (
          <div className="empty"><h3>No commits ahead of {ws.baseBranch}</h3><p>Commit your work to see what this branch would change in a pull request.</p></div>
        ) : (
          branchFiles.map((f) => (
            <div key={f.path} className="chg-row" onClick={() => openDiff(f.path, "branch", false, ws.id)}>
              <span className="chg-letter" style={{ color: (LETTER[f.status] ?? LETTER.M).c }}>{f.status}</span>
              <span className="chg-name truncate">{basename(f.path)}</span>
              <span className="chg-dir truncate muted">{dirname(f.path)}</span>
              <span className="mono" style={{ fontSize: 11 }}><b style={{ color: "var(--ok)" }}>+{f.additions}</b> <b style={{ color: "var(--err)" }}>−{f.deletions}</b></span>
            </div>
          ))
        )}
        {openComments.length > 0 && (
          <section>
            <div className="sec-head"><MessageSquare size={12} /><span>Review comments</span><span className="badge accent">{openComments.length}</span><span className="grow" />
              <button className="btn sm primary" onClick={() => void sendReviewToAgent(ws.id, openComments)}><Send size={12} /> Send to agent</button></div>
            {openComments.map((c) => (
              <div key={c.id} className="cmt-row" onClick={() => openDiff(c.file, "unstaged", false, ws.id)}>
                <span className="mono muted truncate">{basename(c.file)}:{c.line}</span>
                <span className="truncate">{c.text}</span>
              </div>
            ))}
            <div style={{ padding: "4px 10px" }}><button className="btn sm ghost" onClick={() => void useComments.getState().clear(ws.id, false)}>Clear all</button></div>
          </section>
        )}
      </div>

      <div className="commit-box">
        <textarea className="textarea" rows={3} placeholder={staged.length ? "Commit message" : "Commit message (stages all changes)"} value={msg} onChange={(e) => setMsg(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) void commit(); }} />
        <div className="row">
          <button className="btn primary grow" disabled={!!busy || (!staged.length && !unstaged.length)} onClick={() => void commit()}>
            {busy === "Commit" ? <span className="spinner" /> : null}Commit{staged.length ? ` ${staged.length} file${staged.length > 1 ? "s" : ""}` : " all"}
          </button>
          <button className="btn icon" disabled={!!busy} onClick={(e) => openDropdown(e.currentTarget, [
            { label: "Commit & push", onClick: () => void commit(true) },
            { label: "Amend last commit", onClick: () => void commit(false, true) },
            { label: "Amend & force-push (lease)", onClick: () => void commit(true, true) },
            { type: "sep" },
            { label: "Stash all changes", onClick: () => void run("Stash", () => api.gitStash(ws.id, false), "Stashed") },
            { label: "Pop stash", onClick: () => void run("Stash", () => api.gitStash(ws.id, true), "Stash applied") },
          ])}><ChevronDown size={14} /></button>
        </div>
      </div>
    </div>
  );
}
