import clsx from "clsx";
import { File, Search } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { Kbd } from "@/components/Kbd";
import { openFile, openWorkspace } from "@/lib/actions";
import { buildCommands } from "@/lib/commands";
import { basename, dirname } from "@/lib/format";
import { api } from "@/lib/ipc";
import { fuzzyScore } from "@/lib/fuzzy";
import { resolveChord, HOTKEYS } from "@/lib/hotkeys";
import { useData } from "@/stores/data";
import { useUi } from "@/stores/ui";
import type { FileMatch } from "@/types";

interface Item {
  key: string;
  title: string;
  hint?: string;
  right?: string;
  run: () => void;
  icon?: React.ReactNode;
  positions?: number[];
}

function Hl({ text, pos }: { text: string; pos?: number[] }) {
  if (!pos?.length) return <>{text}</>;
  const set = new Set(pos);
  return <>{[...text].map((c, i) => (set.has(i) ? <b key={i} className="hl">{c}</b> : c))}</>;
}

/** Command palette (`>`-less) and quick-open share one surface; Tab / mode switches between them. */
export function Palette({ mode }: { mode: "commands" | "files" }) {
  const close = () => useUi.getState().setOverlay(null);
  const [q, setQ] = useState("");
  const [sel, setSel] = useState(0);
  const [files, setFiles] = useState<FileMatch[]>([]);
  const ws = useData((s) => s.workspaces.find((w) => w.id === useUi.getState().activeWorkspaceId) ?? null);
  const workspaces = useData((s) => s.workspaces);
  const projects = useData((s) => s.projects);
  const settings = useData((s) => s.settings)!;
  const list = useRef<HTMLDivElement>(null);
  const cmds = useMemo(() => buildCommands(), []);

  useEffect(() => {
    if (mode !== "files" || !ws) return;
    const t = setTimeout(() => api.fsSearch(ws.id, q, 50).then(setFiles).catch(() => setFiles([])), 90);
    return () => clearTimeout(t);
  }, [q, mode, ws]);

  const items: Item[] = useMemo(() => {
    if (mode === "files") {
      if (!ws) return [];
      return files.map((f) => ({ key: f.path, title: basename(f.path), hint: dirname(f.path), icon: <File size={14} className="muted" />, run: () => openFile(f.path, undefined, ws.id), positions: f.positions.map((p) => p - (f.path.length - basename(f.path).length)).filter((p) => p >= 0) }));
    }
    const out: { it: Item; score: number }[] = [];
    for (const c of cmds) {
      const s = fuzzyScore(q, `${c.title} ${c.group} ${c.keywords ?? ""}`);
      if (s === null) continue;
      const hk = c.hotkey ? HOTKEYS.find((h) => h.id === c.hotkey) : null;
      out.push({ score: s + (q ? 0 : 0), it: { key: c.id, title: c.title, hint: c.group, right: hk ? resolveChord(hk, settings.hotkeys) : undefined, run: c.run } });
    }
    if (q.trim()) {
      for (const w of workspaces) {
        const p = projects.find((x) => x.id === w.projectId);
        const s = fuzzyScore(q, `${w.name} ${w.branch} ${p?.name ?? ""}`);
        if (s !== null) out.push({ score: s - 1, it: { key: `ws-${w.id}`, title: w.name, hint: `${p?.name ?? ""} · ${w.branch}`, right: "workspace", run: () => openWorkspace(w.id) } });
      }
      out.sort((a, b) => b.score - a.score);
    }
    return out.slice(0, 60).map((x) => x.it);
  }, [mode, q, files, cmds, ws, workspaces, projects, settings.hotkeys]);

  useEffect(() => { setSel(0); }, [q, mode]);
  useEffect(() => { list.current?.querySelector(`[data-i="${sel}"]`)?.scrollIntoView({ block: "nearest" }); }, [sel]);

  const go = (i: number) => {
    const it = items[i];
    if (!it) return;
    close();
    // run after the overlay closes so dialogs opened by the command aren't wiped
    setTimeout(it.run, 0);
  };

  return (
    <div className="overlay top" onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <div className="palette" role="dialog" aria-label={mode === "files" ? "Quick open" : "Command palette"}>
        <div className="palette-input">
          <Search size={15} className="muted" />
          <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} spellCheck={false}
            placeholder={mode === "files" ? (ws ? "Go to file…" : "Select a workspace first") : "Type a command or workspace name…"}
            onKeyDown={(e) => {
              if (e.key === "Escape") close();
              else if (e.key === "ArrowDown") { e.preventDefault(); setSel((s) => Math.min(items.length - 1, s + 1)); }
              else if (e.key === "ArrowUp") { e.preventDefault(); setSel((s) => Math.max(0, s - 1)); }
              else if (e.key === "Enter") go(sel);
            }} />
          <span className="badge">{mode === "files" ? "Files" : "Commands"}</span>
        </div>
        <div className="palette-list" ref={list}>
          {items.length === 0 && <div className="empty"><p>{mode === "files" && !q ? "Start typing to search files." : "Nothing matches."}</p></div>}
          {items.map((it, i) => (
            <div key={it.key} data-i={i} className={clsx("palette-item", i === sel && "sel")} onMouseMove={() => setSel(i)} onClick={() => go(i)}>
              {it.icon}
              <span className="truncate"><Hl text={it.title} pos={it.positions} /></span>
              {it.hint && <span className="muted truncate" style={{ fontSize: 11.5 }}>{it.hint}</span>}
              <span className="grow" />
              {it.right && (it.right === "workspace" ? <span className="badge">workspace</span> : <Kbd chord={it.right} />)}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
