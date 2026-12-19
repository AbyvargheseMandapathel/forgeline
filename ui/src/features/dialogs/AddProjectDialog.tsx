import { open } from "@tauri-apps/plugin-dialog";
import { FolderOpen, GitFork, Plus } from "lucide-react";
import { useState } from "react";
import { Dialog } from "@/components/Dialog";
import { openWorkspace } from "@/lib/actions";
import { api, errorMessage } from "@/lib/ipc";
import { useData } from "@/stores/data";
import { toast } from "@/stores/toasts";
import { useUi } from "@/stores/ui";

export function AddProjectDialog() {
  const close = useUi.getState().closeDialog;
  const [tab, setTab] = useState<"open" | "clone" | "new">("open");
  const [path, setPath] = useState("");
  const [url, setUrl] = useState("");
  const [parent, setParent] = useState("");
  const [folder, setFolder] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const home = useData((s) => s.appInfo?.homeDir);

  const pick = async (set: (v: string) => void) => {
    const r = await open({ directory: true, multiple: false, defaultPath: home });
    if (typeof r === "string") set(r);
  };

  const finish = async (p: { id: string }) => {
    await useData.getState().refreshWorkspaces();
    const main = useData.getState().workspaces.find((w) => w.projectId === p.id && w.kind === "main");
    if (main) openWorkspace(main.id);
    toast.success("Project added");
    close();
  };

  const submit = async () => {
    setBusy(true);
    setErr(null);
    try {
      if (tab === "open") await finish(await api.projectAdd(path.trim()));
      else if (tab === "new") await finish(await api.projectInit(path.trim()));
      else await finish(await api.projectClone(url.trim(), parent.trim(), folder.trim() || undefined));
    } catch (e) {
      setErr(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const ready = tab === "clone" ? url.trim() && parent.trim() : path.trim();

  return (
    <Dialog title="Add a project" subtitle="Forgeline works on git repositories." onClose={close}
      footer={<><button className="btn" onClick={close}>Cancel</button>
        <button className="btn primary" disabled={!ready || busy} onClick={() => void submit()}>{busy ? <span className="spinner" /> : <Plus size={14} />}{tab === "clone" ? "Clone" : tab === "new" ? "Create" : "Add"}</button></>}>
      <div className="seg" style={{ alignSelf: "flex-start" }}>
        <button className={tab === "open" ? "on" : ""} onClick={() => setTab("open")}><FolderOpen size={13} /> Open folder</button>
        <button className={tab === "clone" ? "on" : ""} onClick={() => setTab("clone")}><GitFork size={13} /> Clone URL</button>
        <button className={tab === "new" ? "on" : ""} onClick={() => setTab("new")}><Plus size={13} /> New repo</button>
      </div>
      {tab !== "clone" ? (
        <div className="field"><label>{tab === "open" ? "Repository folder" : "Folder for the new repository"}</label>
          <div className="row"><input className="input mono" data-autofocus value={path} onChange={(e) => setPath(e.target.value)} placeholder="C:\\Users\\you\\code\\my-app" onKeyDown={(e) => e.key === "Enter" && ready && void submit()} />
            <button className="btn" onClick={() => void pick(setPath)}>Browse…</button></div>
          <div className="hint">{tab === "open" ? "Any folder inside a git repository works; linked worktrees resolve to their main repo." : "The folder is created if needed, with `git init` and an initial commit."}</div></div>
      ) : (
        <>
          <div className="field"><label>Repository URL</label><input className="input mono" data-autofocus value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://github.com/owner/repo.git" /></div>
          <div className="field"><label>Clone into</label>
            <div className="row"><input className="input mono" value={parent} onChange={(e) => setParent(e.target.value)} placeholder="C:\\Users\\you\\code" /><button className="btn" onClick={() => void pick(setParent)}>Browse…</button></div></div>
          <div className="field"><label>Folder name <span className="muted">(optional)</span></label><input className="input mono" value={folder} onChange={(e) => setFolder(e.target.value)} /></div>
        </>
      )}
      {err && <div className="error-text selectable" style={{ whiteSpace: "pre-wrap" }}>{err}</div>}
    </Dialog>
  );
}
