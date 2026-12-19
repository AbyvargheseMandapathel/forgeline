import clsx from "clsx";
import { ChevronRight, File, FilePlus, Folder, FolderOpen, FolderPlus, Search } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { openContextMenu } from "@/components/Menu";
import { askConfirm, copyText, openFile } from "@/lib/actions";
import { useTauriEvent } from "@/lib/events";
import { basename, dirname } from "@/lib/format";
import { api, errorMessage } from "@/lib/ipc";
import { useDebounced } from "@/lib/hooks";
import { toast, toastError } from "@/stores/toasts";
import { promptInput } from "@/stores/ui";
import type { DirEntry, FileMatch, GrepMatch, Workspace } from "@/types";

function Tree({ ws, dir, depth, refreshKey }: { ws: Workspace; dir: string; depth: number; refreshKey: number }) {
  const [entries, setEntries] = useState<DirEntry[] | null>(null);
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const [err, setErr] = useState<string | null>(null);

  const load = useCallback(() => {
    api.fsList(ws.id, dir).then((e) => { setEntries(e); setErr(null); }).catch((e) => setErr(errorMessage(e)));
  }, [ws.id, dir]);
  useEffect(load, [load, refreshKey]);

  const act = (e: DirEntry) => (ev: React.MouseEvent) =>
    openContextMenu(ev, [
      ...(e.dir ? [] : [{ label: "Open", onClick: () => openFile(e.path, undefined, ws.id) }]),
      { label: "Open in editor", onClick: () => void api.openInEditor(ws.id, e.path).catch((x) => toastError("Couldn't open editor", x)) },
      { label: "Reveal in Explorer", onClick: () => void api.revealInExplorer(ws.id, e.path) },
      { label: "Copy relative path", onClick: () => void copyText(e.path) },
      { type: "sep" },
      { label: "New file…", onClick: () => void create(e.dir ? e.path : dirname(e.path), false) },
      { label: "New folder…", onClick: () => void create(e.dir ? e.path : dirname(e.path), true) },
      { label: "Rename…", onClick: () => void rename(e) },
      { label: "Delete", danger: true, onClick: () => void remove(e) },
    ]);

  const create = async (parent: string, isDir: boolean) => {
    const name = await promptInput({ title: isDir ? "New folder" : "New file", label: "Name", confirmLabel: "Create" });
    if (!name?.trim()) return;
    try { await api.fsCreate(ws.id, `${parent ? parent + "/" : ""}${name.trim()}`, isDir); window.dispatchEvent(new Event("forgeline:files-refresh")); } catch (e) { toastError("Couldn't create", e); }
  };
  const rename = async (e: DirEntry) => {
    const to = await promptInput({ title: "Rename", initial: e.name, confirmLabel: "Rename" });
    if (!to?.trim() || to === e.name) return;
    try { await api.fsRename(ws.id, e.path, `${dirname(e.path) ? dirname(e.path) + "/" : ""}${to.trim()}`); window.dispatchEvent(new Event("forgeline:files-refresh")); } catch (x) { toastError("Couldn't rename", x); }
  };
  const remove = async (e: DirEntry) => {
    if (!(await askConfirm(`Delete ${e.name}?`, e.dir ? "The folder and everything in it will be permanently deleted." : "This can't be undone.", true, "Delete"))) return;
    try { await api.fsDelete(ws.id, e.path); window.dispatchEvent(new Event("forgeline:files-refresh")); } catch (x) { toastError("Couldn't delete", x); }
  };

  if (err) return <div className="error-text" style={{ padding: 8 }}>{err}</div>;
  if (!entries) return <div style={{ paddingLeft: depth * 12 + 12 }}><span className="spinner" /></div>;
  return (
    <>
      {entries.map((e) => (
        <div key={e.path}>
          <div className={clsx("ft-row", e.ignored && "ignored")} style={{ paddingLeft: depth * 12 + 8 }} onClick={() => (e.dir ? setOpen((o) => ({ ...o, [e.path]: !o[e.path] })) : openFile(e.path, undefined, ws.id))} onContextMenu={act(e)}>
            {e.dir ? <ChevronRight size={12} className={clsx("chev", open[e.path] && "open")} /> : <span style={{ width: 12 }} />}
            {e.dir ? (open[e.path] ? <FolderOpen size={14} className="muted" /> : <Folder size={14} className="muted" />) : <File size={14} className="muted" />}
            <span className="truncate">{e.name}</span>
          </div>
          {e.dir && open[e.path] && <Tree ws={ws} dir={e.path} depth={depth + 1} refreshKey={refreshKey} />}
        </div>
      ))}
      {entries.length === 0 && <div className="muted" style={{ paddingLeft: depth * 12 + 28, fontSize: 11.5 }}>empty</div>}
    </>
  );
}

export function FilesPanel({ ws }: { ws: Workspace }) {
  const [q, setQ] = useState("");
  const [mode, setMode] = useState<"name" | "text">("name");
  const dq = useDebounced(q, 160);
  const [names, setNames] = useState<FileMatch[]>([]);
  const [hits, setHits] = useState<GrepMatch[]>([]);
  const [key, setKey] = useState(0);

  useEffect(() => {
    const h = () => setKey((k) => k + 1);
    window.addEventListener("forgeline:files-refresh", h);
    return () => window.removeEventListener("forgeline:files-refresh", h);
  }, []);
  useTauriEvent<{ workspaceId: string }>("fs:changed", (p) => p.workspaceId === ws.id && setKey((k) => k + 1));

  useEffect(() => {
    if (!dq.trim()) { setNames([]); setHits([]); return; }
    if (mode === "name") api.fsSearch(ws.id, dq, 60).then(setNames).catch(() => setNames([]));
    else api.fsGrep(ws.id, dq).then(setHits).catch((e) => { setHits([]); toast.error("Search failed", errorMessage(e)); });
  }, [dq, mode, ws.id]);

  return (
    <div className="panel-col">
      <div className="files-search">
        <Search size={13} className="muted" />
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={mode === "name" ? "Find file by name" : "Search in files"} spellCheck={false} />
        <div className="seg"><button className={mode === "name" ? "on" : ""} onClick={() => setMode("name")}>Name</button><button className={mode === "text" ? "on" : ""} onClick={() => setMode("text")}>Text</button></div>
        <button className="iconbtn sm" data-tip="New file" onClick={() => void promptInput({ title: "New file", label: "Name", confirmLabel: "Create" }).then((n) => { if (n?.trim()) void api.fsCreate(ws.id, n.trim(), false).then(() => setKey((k) => k + 1)).catch((e) => toastError("Couldn't create", e)); })}><FilePlus size={14} /></button>
        <button className="iconbtn sm" data-tip="New folder" onClick={() => void promptInput({ title: "New folder", label: "Name", confirmLabel: "Create" }).then((n) => { if (n?.trim()) void api.fsCreate(ws.id, n.trim(), true).then(() => setKey((k) => k + 1)).catch((e) => toastError("Couldn't create", e)); })}><FolderPlus size={14} /></button>
      </div>
      <div className="panel-scroll">
        {!q.trim() ? (
          <Tree ws={ws} dir="" depth={0} refreshKey={key} />
        ) : mode === "name" ? (
          names.length === 0 ? <div className="empty"><p>No files match.</p></div> : names.map((m) => (
            <div key={m.path} className="ft-row" onClick={() => openFile(m.path, undefined, ws.id)}>
              <File size={14} className="muted" /><span className="truncate">{basename(m.path)}</span><span className="muted truncate" style={{ fontSize: 11 }}>{dirname(m.path)}</span>
            </div>
          ))
        ) : hits.length === 0 ? <div className="empty"><p>No matches.</p></div> : hits.map((h, i) => (
          <div key={i} className="hit-row" onClick={() => openFile(h.path, h.line, ws.id)}>
            <div className="mono truncate" style={{ fontSize: 11, color: "var(--accent)" }}>{h.path}:{h.line}</div>
            <div className="mono truncate dim" style={{ fontSize: 11.5 }}>{h.text.trim()}</div>
          </div>
        ))}
      </div>
    </div>
  );
}
