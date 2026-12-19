import { openUrl } from "@tauri-apps/plugin-opener";
import { ArrowLeft, ArrowRight, ExternalLink, Globe, Monitor, RotateCw, Smartphone, Tablet } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { openDropdown } from "@/components/Menu";
import { useLayouts } from "@/stores/layouts";
import { useStatus } from "@/stores/status";

const DEVICES = { desktop: { w: "100%", icon: Monitor }, tablet: { w: "820px", icon: Tablet }, mobile: { w: "390px", icon: Smartphone } } as const;

function normalizeUrl(raw: string): string {
  const v = raw.trim();
  if (!v) return "";
  if (/^\d{2,5}$/.test(v)) return `http://localhost:${v}`;
  if (/^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?(\/|$)/i.test(v)) return `http://${v}`;
  if (/^https?:\/\//i.test(v)) return v;
  if (/^[\w-]+(\.[\w-]+)+(:\d+)?(\/|$)/.test(v)) return `https://${v}`;
  return `https://duckduckgo.com/?q=${encodeURIComponent(v)}`;
}

export function BrowserView({ workspaceId, paneId, url }: { workspaceId: string; paneId: string; url: string }) {
  const [input, setInput] = useState(url);
  const [hist, setHist] = useState<string[]>(url ? [url] : []);
  const [idx, setIdx] = useState(url ? 0 : -1);
  const [device, setDevice] = useState<keyof typeof DEVICES>("desktop");
  const [nonce, setNonce] = useState(0);
  const frame = useRef<HTMLIFrameElement>(null);
  const allPorts = useStatus((s) => s.ports);
  const ports = useMemo(() => allPorts.filter((p) => p.workspaceId === workspaceId), [allPorts, workspaceId]);
  const current = idx >= 0 ? hist[idx] : "";

  // Auto-open the first detected dev server when the pane starts blank.
  useEffect(() => {
    if (!current && ports.length) go(`http://localhost:${ports[0].port}`);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ports.length]);

  const go = (raw: string) => {
    const u = normalizeUrl(raw);
    if (!u) return;
    const next = [...hist.slice(0, idx + 1), u];
    setHist(next);
    setIdx(next.length - 1);
    setInput(u);
    useLayouts.getState().patchPane(workspaceId, paneId, { content: { kind: "browser", url: u }, title: new URL(u).host });
  };
  const step = (d: -1 | 1) => {
    const n = idx + d;
    if (n < 0 || n >= hist.length) return;
    setIdx(n);
    setInput(hist[n]);
  };

  return (
    <div className="browser">
      <div className="browser-bar">
        <button className="iconbtn" disabled={idx <= 0} onClick={() => step(-1)}><ArrowLeft size={15} /></button>
        <button className="iconbtn" disabled={idx >= hist.length - 1} onClick={() => step(1)}><ArrowRight size={15} /></button>
        <button className="iconbtn" disabled={!current} onClick={() => setNonce((n) => n + 1)}><RotateCw size={14} /></button>
        <form className="grow" onSubmit={(e) => { e.preventDefault(); go(input); }}>
          <input className="input mono" value={input} onChange={(e) => setInput(e.target.value)} placeholder="localhost:3000, a port number, or a URL" spellCheck={false} />
        </form>
        <button className="btn sm" onClick={(e) => openDropdown(e.currentTarget, ports.length ? ports.map((p) => ({ label: `localhost:${p.port}  ·  ${p.process}`, onClick: () => go(`http://localhost:${p.port}`) })) : [{ label: "No dev servers detected yet", disabled: true, onClick: () => {} }])}>
          <Globe size={13} /> Ports{ports.length > 0 && <span className="badge accent">{ports.length}</span>}
        </button>
        <div className="seg">
          {(Object.keys(DEVICES) as (keyof typeof DEVICES)[]).map((d) => {
            const I = DEVICES[d].icon;
            return <button key={d} className={device === d ? "on" : ""} onClick={() => setDevice(d)} data-tip={d}><I size={13} /></button>;
          })}
        </div>
        <button className="iconbtn" disabled={!current} data-tip="Open in system browser" data-tip-pos="bottom-end" onClick={() => current && void openUrl(current)}><ExternalLink size={14} /></button>
      </div>
      <div className="browser-stage">
        {current ? (
          <iframe key={`${current}-${nonce}`} ref={frame} src={current} title="preview" className="browser-frame" style={{ width: DEVICES[device].w }} sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-modals allow-downloads" />
        ) : (
          <div className="empty"><div className="ico"><Globe size={20} /></div><h3>Preview your app</h3><p>Start a dev server in a terminal — Forgeline detects its port automatically. Or type a URL above.</p></div>
        )}
      </div>
    </div>
  );
}
