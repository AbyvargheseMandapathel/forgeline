import { GitCommitHorizontal } from "lucide-react";
import { useEffect, useState } from "react";
import { copyText } from "@/lib/actions";
import { relativeTime } from "@/lib/format";
import { api, errorMessage } from "@/lib/ipc";
import { useGit } from "@/stores/git";
import type { LogEntry, Workspace } from "@/types";

export function HistoryPanel({ ws }: { ws: Workspace }) {
  const [list, setList] = useState<LogEntry[] | null>(null);
  const [branchOnly, setBranchOnly] = useState(ws.kind === "worktree");
  const [err, setErr] = useState<string | null>(null);
  const head = useGit((s) => s.status[ws.id]?.head);
  useEffect(() => {
    setList(null);
    api.gitLog(ws.id, 80, branchOnly).then((l) => { setList(l); setErr(null); }).catch((e) => setErr(errorMessage(e)));
  }, [ws.id, branchOnly, head]);
  return (
    <div className="panel-col">
      <div className="seg" style={{ margin: "0 10px 8px", alignSelf: "stretch" }}>
        <button className={branchOnly ? "on" : ""} style={{ flex: 1, justifyContent: "center" }} onClick={() => setBranchOnly(true)}>This branch</button>
        <button className={!branchOnly ? "on" : ""} style={{ flex: 1, justifyContent: "center" }} onClick={() => setBranchOnly(false)}>All history</button>
      </div>
      <div className="panel-scroll">
        {err && <div className="error-text panel-pad">{err}</div>}
        {!list && !err && <div className="panel-pad"><span className="spinner" /></div>}
        {list?.length === 0 && <div className="empty"><p>No commits{branchOnly ? ` ahead of ${ws.baseBranch}` : ""}.</p></div>}
        {list?.map((c) => (
          <div key={c.hash} className="log-row" onClick={() => void copyText(c.hash, `Copied ${c.short}`)} title={c.body || c.subject}>
            <GitCommitHorizontal size={14} className="muted" />
            <div className="grow" style={{ minWidth: 0 }}><div className="truncate">{c.subject}</div><div className="muted" style={{ fontSize: 11 }}>{c.author} · {relativeTime(c.date * 1000)}</div></div>
            <span className="mono muted" style={{ fontSize: 11 }}>{c.short}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
