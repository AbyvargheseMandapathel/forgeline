import { FitAddon } from "@xterm/addon-fit";
import { SearchAddon } from "@xterm/addon-search";
import { Unicode11Addon } from "@xterm/addon-unicode11";
import { WebLinksAddon } from "@xterm/addon-web-links";
import { WebglAddon } from "@xterm/addon-webgl";
import { Terminal } from "@xterm/xterm";
import "@xterm/xterm/css/xterm.css";
import { openUrl } from "@tauri-apps/plugin-opener";
import { ChevronDown, ChevronUp, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { api, Channel } from "@/lib/ipc";
import { themeById } from "@/lib/theme";
import { useData } from "@/stores/data";
import { useLayouts } from "@/stores/layouts";
import { toast } from "@/stores/toasts";
import { openContextMenu } from "@/components/Menu";

interface Props {
  terminalId: string;
  workspaceId: string;
  paneId: string;
  active: boolean;
  onSplit: (dir: "row" | "col") => void;
}

export function TerminalView({ terminalId, workspaceId, paneId, active, onSplit }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const termRef = useRef<Terminal | null>(null);
  const searchRef = useRef<SearchAddon | null>(null);
  const fitRef = useRef<FitAddon | null>(null);
  const [find, setFind] = useState(false);
  const [query, setQuery] = useState("");
  const settings = useData((s) => s.settings);
  const themeId = settings?.theme ?? "midnight";
  const t = settings?.terminal;
  const exitCode = useLayouts((s) => s.exited[terminalId]);
  const exited = exitCode !== undefined;

  // ---- create / attach once per terminal ----
  useEffect(() => {
    const el = host.current;
    if (!el) return;
    const s = useData.getState().settings!;
    const term = new Terminal({
      fontFamily: s.terminal.fontFamily,
      fontSize: s.terminal.fontSize,
      lineHeight: s.terminal.lineHeight,
      cursorStyle: s.terminal.cursorStyle,
      cursorBlink: s.terminal.cursorBlink,
      scrollback: s.terminal.scrollback,
      theme: themeById(s.theme).terminal,
      allowProposedApi: true,
      allowTransparency: false,
      macOptionIsMeta: false,
      convertEol: false,
      windowsPty: { backend: "conpty", buildNumber: 22621 },
      smoothScrollDuration: 0,
    });
    const fit = new FitAddon();
    const search = new SearchAddon();
    term.loadAddon(fit);
    term.loadAddon(search);
    term.loadAddon(new Unicode11Addon());
    term.unicode.activeVersion = "11";
    term.loadAddon(new WebLinksAddon((_, uri) => void openUrl(uri).catch(() => toast.error("Couldn't open link", uri))));
    term.open(el);
    if (s.terminal.gpu) {
      try {
        const gl = new WebglAddon();
        gl.onContextLoss(() => gl.dispose());
        term.loadAddon(gl);
      } catch {
        /* software renderer fallback */
      }
    }
    termRef.current = term;
    searchRef.current = search;
    fitRef.current = fit;

    // While replaying history, terminal query responses must not be echoed back to the shell.
    let replaying = true;
    let gotFirst = false;
    const channel = new Channel<ArrayBuffer>();
    channel.onmessage = (data) => {
      const bytes = data instanceof ArrayBuffer ? new Uint8Array(data) : new Uint8Array(data as unknown as number[]);
      // A fresh ConPTY only ever emits its cursor-position query: that one must be answered or the shell never starts.
      if (replaying && !gotFirst && bytes.length <= 16) replaying = false;
      gotFirst = true;
      term.write(bytes);
    };

    const sub = term.onData((d) => {
      if (replaying) return;
      void api.terminalWrite(terminalId, d).catch(() => {});
    });

    // App-level chords that must reach the window handler, not the shell.
    term.attachCustomKeyEventHandler((e) => {
      if (e.type !== "keydown") return true;
      if (e.ctrlKey && !e.shiftKey && !e.altKey && e.key === "c" && term.hasSelection()) {
        void navigator.clipboard.writeText(term.getSelection());
        term.clearSelection();
        return false;
      }
      if (e.ctrlKey && e.shiftKey && e.key.toLowerCase() === "c") {
        void navigator.clipboard.writeText(term.getSelection());
        return false;
      }
      if (e.ctrlKey && !e.altKey && e.key === "v") {
        void navigator.clipboard.readText().then((txt) => txt && term.paste(txt));
        return false;
      }
      if (e.ctrlKey && e.shiftKey && e.key.toLowerCase() === "v") {
        void navigator.clipboard.readText().then((txt) => txt && term.paste(txt));
        return false;
      }
      if (e.ctrlKey && e.key.toLowerCase() === "f" && e.altKey) {
        setFind(true);
        return false;
      }
      return true;
    });

    const syncSize = () => {
      try {
        fit.fit();
        void api.terminalResize(terminalId, term.cols, term.rows).catch(() => {});
      } catch {
        /* element hidden */
      }
    };
    syncSize();
    let raf = 0;
    const ro = new ResizeObserver(() => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => el.offsetParent && syncSize());
    });
    ro.observe(el);

    let disposed = false;
    api
      .terminalAttach(terminalId, channel)
      .then(() => {
        if (disposed) return;
        // Replay bytes are queued on the same channel; release input after they are parsed.
        term.write("", () => {
          replaying = false;
        });
        syncSize();
      })
      .catch((e) => {
        term.write(`\r\n\x1b[31mCould not attach to terminal: ${String(e?.message ?? e)}\x1b[0m\r\n`);
        replaying = false;
      });

    const focusIn = () => {
      void api.terminalAck(terminalId).catch(() => {});
      useLayouts.getState().focusPane(workspaceId, paneId);
    };
    term.textarea?.addEventListener("focus", focusIn);

    return () => {
      disposed = true;
      cancelAnimationFrame(raf);
      ro.disconnect();
      sub.dispose();
      term.textarea?.removeEventListener("focus", focusIn);
      void api.terminalDetach(terminalId).catch(() => {});
      term.dispose();
      termRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [terminalId]);

  // ---- live appearance updates ----
  useEffect(() => {
    const term = termRef.current;
    if (!term || !t) return;
    term.options.fontFamily = t.fontFamily;
    term.options.fontSize = t.fontSize;
    term.options.lineHeight = t.lineHeight;
    term.options.cursorStyle = t.cursorStyle;
    term.options.cursorBlink = t.cursorBlink;
    term.options.scrollback = t.scrollback;
    term.options.theme = themeById(themeId).terminal;
    requestAnimationFrame(() => {
      try {
        fitRef.current?.fit();
        void api.terminalResize(terminalId, term.cols, term.rows).catch(() => {});
      } catch {
        /* hidden */
      }
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [t, themeId]);

  // ---- focus follows active pane ----
  useEffect(() => {
    if (active && !exited) termRef.current?.focus();
  }, [active, exited]);

  const doSearch = (dir: 1 | -1, q = query) => {
    if (!q) return;
    const opts = { decorations: { matchBackground: "#ff7a2f55", activeMatchBackground: "#ffb86c88", matchOverviewRuler: "#7c8cff", activeMatchColorOverviewRuler: "#ffb86c" } };
    dir === 1 ? searchRef.current?.findNext(q, opts) : searchRef.current?.findPrevious(q, opts);
  };

  return (
    <div
      className="term-wrap"
      onContextMenu={(e) => {
        const term = termRef.current;
        openContextMenu(e, [
          { label: "Copy", disabled: !term?.hasSelection(), shortcut: "Ctrl+C", onClick: () => term && void navigator.clipboard.writeText(term.getSelection()) },
          { label: "Paste", shortcut: "Ctrl+V", onClick: () => void navigator.clipboard.readText().then((x) => x && term?.paste(x)) },
          { label: "Select all", onClick: () => term?.selectAll() },
          { type: "sep" },
          { label: "Find…", shortcut: "Ctrl+Alt+F", onClick: () => setFind(true) },
          { label: "Clear", onClick: () => term?.clear() },
          { type: "sep" },
          { label: "Split right", onClick: () => onSplit("row") },
          { label: "Split down", onClick: () => onSplit("col") },
        ]);
      }}
    >
      <div ref={host} className="term-host" />
      {find && (
        <div className="term-find">
          <input autoFocus className="input" placeholder="Find in terminal" value={query}
            onChange={(e) => { setQuery(e.target.value); doSearch(1, e.target.value); }}
            onKeyDown={(e) => {
              if (e.key === "Enter") doSearch(e.shiftKey ? -1 : 1);
              if (e.key === "Escape") { setFind(false); searchRef.current?.clearDecorations(); termRef.current?.focus(); }
            }} />
          <button className="iconbtn sm" onClick={() => doSearch(-1)}><ChevronUp size={14} /></button>
          <button className="iconbtn sm" onClick={() => doSearch(1)}><ChevronDown size={14} /></button>
          <button className="iconbtn sm" onClick={() => { setFind(false); searchRef.current?.clearDecorations(); }}><X size={14} /></button>
        </div>
      )}
      {exited && (
        <div className="term-exited">
          <span>Process exited{exitCode != null ? ` with code ${exitCode}` : ""}</span>
          <button className="btn sm primary" onClick={async () => {
            try {
              const info = await api.terminalSpawn({ workspaceId });
              useLayouts.setState((s) => ({ terminals: { ...s.terminals, [info.id]: info } }));
              useLayouts.getState().patchPane(workspaceId, paneId, { content: { kind: "terminal", terminalId: info.id }, title: info.title });
            } catch (e) { toast.error("Couldn't restart", String((e as Error).message)); }
          }}>Restart shell</button>
        </div>
      )}
    </div>
  );
}
