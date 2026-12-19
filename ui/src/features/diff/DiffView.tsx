import clsx from "clsx";
import { ArrowDownToLine, ArrowUpFromLine, Columns2, MessageSquarePlus, Rows2, Undo2, Send, Check, Trash2 } from "lucide-react";
import { Fragment, useCallback, useEffect, useMemo, useState } from "react";
import { askConfirm, openFile, sendReviewToAgent } from "@/lib/actions";
import { api, errorMessage } from "@/lib/ipc";
import { useComments } from "@/stores/comments";
import { useGit } from "@/stores/git";
import { toast, toastError } from "@/stores/toasts";
import type { DiffTarget, FileDiff, Hunk, ReviewComment } from "@/types";
import { toSplitRows, toUnifiedCells, type Cell } from "./pairing";

interface Props {
  workspaceId: string;
  path: string;
  target: DiffTarget;
  untracked: boolean;
}

const MODE_KEY = "forgeline.diffMode";

function renderText(text: string, mark?: [number, number]) {
  if (!mark) return text || " ";
  const [a, b] = mark;
  return (
    <>
      {text.slice(0, a)}
      <mark>{text.slice(a, b) || " "}</mark>
      {text.slice(b)}
    </>
  );
}

export function DiffView({ workspaceId, path, target, untracked }: Props) {
  const [diff, setDiff] = useState<FileDiff | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [mode, setMode] = useState<"split" | "unified">(() => (localStorage.getItem(MODE_KEY) as "split" | "unified") || "unified");
  const [selected, setSelected] = useState<Record<number, Set<number>>>({});
  const [draft, setDraft] = useState<{ side: "old" | "new"; line: number } | null>(null);
  const [draftText, setDraftText] = useState("");
  const tick = useGit((s) => s.tick[workspaceId] ?? 0);
  const refreshStatus = useGit((s) => s.refresh);
  const comments = useComments((s) => s.byWs[workspaceId]);
  const { load: loadComments, add, resolve, remove, edit } = useComments.getState();

  useEffect(() => void loadComments(workspaceId).catch(() => {}), [workspaceId, loadComments]);

  const load = useCallback(async () => {
    try {
      const d = await api.gitDiff(workspaceId, path, target, untracked, 3);
      setDiff(d);
      setErr(null);
    } catch (e) {
      setErr(errorMessage(e));
    } finally {
      setLoading(false);
    }
  }, [workspaceId, path, target, untracked]);

  useEffect(() => {
    setLoading(true);
    setSelected({});
    void load();
  }, [load, tick]);

  const fileComments = useMemo(() => (comments ?? []).filter((c) => c.file === path), [comments, path]);
  const commentAt = (side: "old" | "new", line: number | null) => (line == null ? [] : fileComments.filter((c) => c.side === side && c.line === line));

  const afterChange = async () => {
    await refreshStatus(workspaceId);
    useGit.getState().bump(workspaceId);
  };

  const hunkAction = async (h: number, action: "stage" | "unstage" | "discard", lines?: number[]) => {
    if (action === "discard" && !(await askConfirm(lines?.length ? "Discard selected lines?" : "Discard this hunk?", "This permanently reverts the change in your working tree.", true, "Discard"))) return;
    try {
      await api.gitApplyHunk(workspaceId, path, h, action, lines);
      await afterChange();
    } catch (e) {
      toastError(`Couldn't ${action}`, e);
    }
  };

  const toggleLine = (h: number, i: number) =>
    setSelected((s) => {
      const set = new Set(s[h] ?? []);
      set.has(i) ? set.delete(i) : set.add(i);
      return { ...s, [h]: set };
    });

  const setModeP = (m: "split" | "unified") => {
    setMode(m);
    localStorage.setItem(MODE_KEY, m);
  };

  const submitDraft = async () => {
    if (!draft || !draftText.trim()) return;
    try {
      await add(workspaceId, path, draft.line, draft.side, draftText.trim());
      setDraft(null);
      setDraftText("");
    } catch (e) {
      toastError("Couldn't save comment", e);
    }
  };

  if (loading && !diff) return <div className="diff-empty"><span className="spinner lg" /></div>;
  if (err) return <div className="diff-empty error-text">{err}</div>;
  if (!diff) return null;

  const canStage = target === "unstaged";
  const canUnstage = target === "staged";

  const commentThread = (side: "old" | "new", line: number | null, span: number) => {
    const list = commentAt(side, line);
    const isDraft = draft && draft.side === side && draft.line === line;
    if (!list.length && !isDraft) return null;
    return (
      <div className="diff-thread" style={{ gridColumn: `1 / span ${span}` }}>
        {list.map((c) => <CommentCard key={c.id} c={c} onResolve={(r) => void resolve(workspaceId, c.id, r)} onDelete={() => void remove(workspaceId, c.id)} onEdit={(t) => void edit(workspaceId, c.id, t)} />)}
        {isDraft && (
          <div className="comment-draft">
            <textarea autoFocus className="textarea" placeholder="Leave a comment for the agent… (Ctrl+Enter to save)" value={draftText} onChange={(e) => setDraftText(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) void submitDraft(); if (e.key === "Escape") { setDraft(null); setDraftText(""); } }} />
            <div className="row" style={{ justifyContent: "flex-end" }}>
              <button className="btn sm ghost" onClick={() => { setDraft(null); setDraftText(""); }}>Cancel</button>
              <button className="btn sm primary" disabled={!draftText.trim()} onClick={() => void submitDraft()}>Comment</button>
            </div>
          </div>
        )}
      </div>
    );
  };

  const gutterBtn = (side: "old" | "new", line: number | null) =>
    line == null ? null : (
      <button className="cmt-btn" data-tip="Add comment" onClick={() => { setDraft({ side, line }); setDraftText(""); }}><MessageSquarePlus size={12} /></button>
    );

  const renderUnified = (h: Hunk, hi: number) =>
    toUnifiedCells(h).map((c) => {
      const l = c.line;
      const side = l.kind === "-" ? "old" : "new";
      const no = l.kind === "-" ? l.oldNo : l.newNo;
      const sel = selected[hi]?.has(c.idx);
      const changed = l.kind === "+" || l.kind === "-";
      return (
        <Fragment key={c.idx}>
          <div className={clsx("dl", "u", l.kind === "+" && "add", l.kind === "-" && "del", sel && "sel")}>
            <span className={clsx("ln", changed && (canStage || canUnstage) && "pick")} onClick={() => changed && (canStage || canUnstage) && toggleLine(hi, c.idx)}>{l.oldNo ?? ""}</span>
            <span className="ln">{l.newNo ?? ""}</span>
            <span className="gut">{gutterBtn(side, no)}</span>
            <span className="sign">{l.kind === "\\" ? "" : l.kind}</span>
            <span className="code">{l.kind === "\\" ? <i>{l.text}</i> : renderText(l.text, c.mark?.[0] !== undefined ? c.mark : undefined)}</span>
          </div>
          {commentThread(side, no, 5)}
        </Fragment>
      );
    });

  const renderSplit = (h: Hunk, hi: number) =>
    toSplitRows(h).map((r, ri) => {
      const cell = (c: Cell | null, side: "old" | "new") => {
        if (!c) return <><span className="ln empty" /><span className="code empty" /></>;
        const l = c.line;
        const no = side === "old" ? l.oldNo : l.newNo;
        const changed = l.kind === "+" || l.kind === "-";
        const sel = selected[hi]?.has(c.idx);
        return (
          <>
            <span className={clsx("ln", changed && (canStage || canUnstage) && "pick", sel && "sel")} onClick={() => changed && (canStage || canUnstage) && toggleLine(hi, c.idx)}>
              {no ?? ""}
              {gutterBtn(side, no)}
            </span>
            <span className={clsx("code", l.kind === "+" && "add", l.kind === "-" && "del", sel && "sel")}>{l.kind === "\\" ? <i>{l.text}</i> : renderText(l.text, c.mark)}</span>
          </>
        );
      };
      return (
        <Fragment key={ri}>
          <div className="dl s">{cell(r.left, "old")}{cell(r.right, "new")}</div>
          {commentThread("old", r.left?.line.oldNo ?? null, 4)}
          {r.right?.line.kind !== " " || r.left?.line !== r.right?.line ? commentThread("new", r.right?.line.newNo ?? null, 4) : null}
        </Fragment>
      );
    });

  return (
    <div className="diff">
      <div className="diff-bar">
        <span className="mono truncate grow" title={path}>{path}</span>
        {diff.newFile && <span className="badge ok">new</span>}
        {diff.deleted && <span className="badge err">deleted</span>}
        <span className="diff-stat"><b className="add">+{diff.additions}</b> <b className="del">−{diff.deletions}</b></span>
        <div className="seg">
          <button className={mode === "unified" ? "on" : ""} onClick={() => setModeP("unified")} data-tip="Unified"><Rows2 size={13} /></button>
          <button className={mode === "split" ? "on" : ""} onClick={() => setModeP("split")} data-tip="Side by side"><Columns2 size={13} /></button>
        </div>
        {!diff.deleted && <button className="btn sm ghost" onClick={() => openFile(path, undefined, workspaceId)}>Open file</button>}
      </div>
      <div className="diff-body">
        {diff.binary ? (
          <div className="diff-empty muted">Binary file not shown</div>
        ) : diff.hunks.length === 0 ? (
          <div className="diff-empty muted">{diff.newFile ? "Empty file" : "No textual changes"}</div>
        ) : (
          diff.hunks.map((h, hi) => {
            const sel = [...(selected[hi] ?? [])];
            return (
              <div key={hi} className="hunk">
                <div className="hunk-head">
                  <span className="mono truncate grow">{h.header}</span>
                  {sel.length > 0 && <span className="badge accent">{sel.length} line{sel.length > 1 ? "s" : ""}</span>}
                  {canStage && <button className="btn sm" onClick={() => void hunkAction(hi, "stage", sel.length ? sel : undefined)}><ArrowDownToLine size={12} />{sel.length ? "Stage lines" : "Stage hunk"}</button>}
                  {canUnstage && <button className="btn sm" onClick={() => void hunkAction(hi, "unstage", sel.length ? sel : undefined)}><ArrowUpFromLine size={12} />{sel.length ? "Unstage lines" : "Unstage hunk"}</button>}
                  {canStage && !untracked && <button className="btn sm ghost" onClick={() => void hunkAction(hi, "discard", sel.length ? sel : undefined)} data-tip={sel.length ? "Discard lines" : "Discard hunk"}><Undo2 size={12} /></button>}
                </div>
                <div className={clsx("hunk-lines", mode)}>{mode === "unified" ? renderUnified(h, hi) : renderSplit(h, hi)}</div>
              </div>
            );
          })
        )}
        {diff.truncated && <div className="diff-empty muted">Diff truncated — open the file to see everything.</div>}
        {fileComments.some((c) => !c.resolved) && (
          <div className="diff-foot">
            <button className="btn sm primary" onClick={() => void sendReviewToAgent(workspaceId, fileComments).then((ok) => ok && toast.info("Comments sent"))}><Send size={12} /> Send {fileComments.filter((c) => !c.resolved).length} comment(s) to agent</button>
          </div>
        )}
      </div>
    </div>
  );
}

function CommentCard({ c, onResolve, onDelete, onEdit }: { c: ReviewComment; onResolve: (r: boolean) => void; onDelete: () => void; onEdit: (t: string) => void }) {
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(c.text);
  return (
    <div className={clsx("comment", c.resolved && "resolved")}>
      {editing ? (
        <>
          <textarea className="textarea" value={text} onChange={(e) => setText(e.target.value)} autoFocus />
          <div className="row" style={{ justifyContent: "flex-end" }}>
            <button className="btn sm ghost" onClick={() => { setEditing(false); setText(c.text); }}>Cancel</button>
            <button className="btn sm primary" onClick={() => { onEdit(text.trim()); setEditing(false); }}>Save</button>
          </div>
        </>
      ) : (
        <>
          <div className="comment-text selectable" onDoubleClick={() => setEditing(true)}>{c.text}</div>
          <div className="comment-actions">
            <button className="iconbtn sm" data-tip={c.resolved ? "Reopen" : "Resolve"} onClick={() => onResolve(!c.resolved)}><Check size={13} /></button>
            <button className="iconbtn sm" data-tip="Delete" onClick={onDelete}><Trash2 size={13} /></button>
          </div>
        </>
      )}
    </div>
  );
}
