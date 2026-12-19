import { defaultKeymap, history, historyKeymap, indentWithTab } from "@codemirror/commands";
import { css } from "@codemirror/lang-css";
import { html } from "@codemirror/lang-html";
import { javascript } from "@codemirror/lang-javascript";
import { json } from "@codemirror/lang-json";
import { markdown } from "@codemirror/lang-markdown";
import { python } from "@codemirror/lang-python";
import { rust } from "@codemirror/lang-rust";
import { bracketMatching, HighlightStyle, indentOnInput, syntaxHighlighting, type LanguageSupport } from "@codemirror/language";
import { highlightSelectionMatches, searchKeymap } from "@codemirror/search";
import { Compartment, EditorState } from "@codemirror/state";
import { drawSelection, EditorView, highlightActiveLine, highlightActiveLineGutter, keymap, lineNumbers, type ViewUpdate } from "@codemirror/view";
import { tags as t } from "@lezer/highlight";
import { useEffect, useRef, useState } from "react";
import { askConfirm } from "@/lib/actions";
import { extOf } from "@/lib/format";
import { api, errorMessage } from "@/lib/ipc";
import { useLayouts } from "@/stores/layouts";
import { toast, toastError } from "@/stores/toasts";
import { useTauriEvent } from "@/lib/events";

function languageFor(path: string): LanguageSupport | null {
  switch (extOf(path)) {
    case "js": case "jsx": case "mjs": case "cjs": return javascript({ jsx: true });
    case "ts": case "tsx": case "mts": case "cts": return javascript({ jsx: true, typescript: true });
    case "json": case "jsonc": return json();
    case "md": case "mdx": return markdown();
    case "html": case "htm": case "vue": case "svelte": return html();
    case "css": case "scss": case "less": return css();
    case "py": return python();
    case "rs": return rust();
    default: return null;
  }
}

const highlight = HighlightStyle.define([
  { tag: [t.keyword, t.modifier, t.operatorKeyword], color: "var(--syn-keyword)" },
  { tag: [t.string, t.special(t.string), t.regexp], color: "var(--syn-string)" },
  { tag: [t.number, t.bool, t.null, t.atom], color: "var(--syn-number)" },
  { tag: [t.comment, t.lineComment, t.blockComment], color: "var(--fg-3)", fontStyle: "italic" },
  { tag: [t.function(t.variableName), t.function(t.propertyName), t.labelName], color: "var(--syn-func)" },
  { tag: [t.typeName, t.className, t.namespace], color: "var(--syn-type)" },
  { tag: [t.propertyName, t.attributeName], color: "var(--syn-prop)" },
  { tag: [t.tagName, t.angleBracket], color: "var(--syn-tag)" },
  { tag: [t.heading], color: "var(--syn-func)", fontWeight: "700" },
  { tag: [t.link, t.url], color: "var(--accent)", textDecoration: "underline" },
  { tag: [t.operator, t.punctuation], color: "var(--fg-1)" },
]);

const editorTheme = EditorView.theme({
  "&": { height: "100%", backgroundColor: "var(--bg-0)", color: "var(--fg-0)", fontSize: "12.5px" },
  ".cm-scroller": { fontFamily: "var(--font-mono)", lineHeight: "1.6" },
  ".cm-content": { caretColor: "var(--accent)" },
  ".cm-gutters": { backgroundColor: "var(--bg-0)", color: "var(--fg-3)", border: "none" },
  ".cm-activeLine": { backgroundColor: "rgba(127,127,160,0.08)" },
  ".cm-activeLineGutter": { backgroundColor: "transparent", color: "var(--fg-1)" },
  ".cm-selectionBackground, &.cm-focused .cm-selectionBackground, ::selection": { backgroundColor: "rgba(var(--accent-rgb), 0.3) !important" },
  ".cm-cursor": { borderLeftColor: "var(--accent)" },
  ".cm-matchingBracket": { backgroundColor: "rgba(var(--accent-rgb), 0.25)", outline: "none" },
  ".cm-searchMatch": { backgroundColor: "rgba(251,191,36,0.3)" },
  ".cm-panels": { backgroundColor: "var(--bg-2)", color: "var(--fg-0)", borderTop: "1px solid var(--line)" },
  ".cm-textfield": { background: "var(--bg-1)", border: "1px solid var(--line-strong)", borderRadius: "5px", color: "var(--fg-0)" },
  ".cm-button": { background: "var(--bg-3)", border: "1px solid var(--line-strong)", color: "var(--fg-0)", borderRadius: "5px", backgroundImage: "none" },
  "&.cm-focused": { outline: "none" },
});

interface Props {
  workspaceId: string;
  paneId: string;
  path: string;
  line?: number;
}

export function FileEditor({ workspaceId, paneId, path, line }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const viewRef = useRef<EditorView | null>(null);
  const mtime = useRef(0);
  const saved = useRef("");
  const [state, setState] = useState<{ loading: boolean; error?: string; binary?: boolean; truncated?: boolean }>({ loading: true });
  const [dirty, setDirty] = useState(false);
  const dirtyRef = useRef(false);
  const lang = useRef(new Compartment());

  const setDirtyBoth = (d: boolean) => {
    dirtyRef.current = d;
    setDirty(d);
    const title = path.split("/").pop() ?? path;
    useLayouts.getState().patchPane(workspaceId, paneId, { title: d ? `${title} ●` : title });
  };

  const save = async () => {
    const v = viewRef.current;
    if (!v || state.truncated) return;
    const content = v.state.doc.toString();
    try {
      mtime.current = await api.fsWrite(workspaceId, path, content, mtime.current);
    } catch (e) {
      if (errorMessage(e).startsWith("conflict")) {
        if (!(await askConfirm("File changed on disk", "An agent or another program modified this file after you opened it. Overwrite with your version?", true, "Overwrite"))) return;
        try {
          mtime.current = await api.fsWrite(workspaceId, path, content);
        } catch (e2) {
          return toastError("Save failed", e2);
        }
      } else return toastError("Save failed", e);
    }
    saved.current = content;
    setDirtyBoth(false);
    toast.success("Saved", path.split("/").pop());
  };
  const saveRef = useRef(save);
  saveRef.current = save;

  const jump = (v: EditorView, ln?: number) => {
    if (!ln) return;
    const l = v.state.doc.line(Math.min(Math.max(1, ln), v.state.doc.lines));
    v.dispatch({ selection: { anchor: l.from }, effects: EditorView.scrollIntoView(l.from, { y: "center" }) });
  };

  const load = async (initial: boolean) => {
    try {
      const f = await api.fsRead(workspaceId, path);
      mtime.current = f.mtime;
      if (f.binary) return setState({ loading: false, binary: true });
      saved.current = f.content;
      const v = viewRef.current;
      if (v) {
        v.dispatch({ changes: { from: 0, to: v.state.doc.length, insert: f.content } });
        setDirtyBoth(false);
      }
      setState({ loading: false, truncated: f.truncated });
      if (initial && v) jump(v, line);
    } catch (e) {
      setState({ loading: false, error: errorMessage(e) });
    }
  };

  useEffect(() => {
    if (!host.current) return;
    const view = new EditorView({
      parent: host.current,
      state: EditorState.create({
        doc: "",
        extensions: [
          lineNumbers(), highlightActiveLineGutter(), highlightActiveLine(), history(), drawSelection(), indentOnInput(), bracketMatching(), highlightSelectionMatches(),
          syntaxHighlighting(highlight), editorTheme, lang.current.of(languageFor(path) ?? []),
          keymap.of([{ key: "Mod-s", run: () => { void saveRef.current(); return true; } }, indentWithTab, ...searchKeymap, ...historyKeymap, ...defaultKeymap]),
          EditorView.updateListener.of((u: ViewUpdate) => {
            if (u.docChanged) {
              const d = u.state.doc.toString() !== saved.current;
              if (d !== dirtyRef.current) setDirtyBoth(d);
            }
          }),
        ],
      }),
    });
    viewRef.current = view;
    void load(true);
    return () => view.destroy();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path, workspaceId]);

  useEffect(() => {
    if (viewRef.current && line) jump(viewRef.current, line);
  }, [line]);

  // Reload when an agent edits the file, unless the user has unsaved changes.
  useTauriEvent<{ workspaceId: string }>("fs:changed", (p) => {
    if (p.workspaceId !== workspaceId || dirtyRef.current) return;
    void api.fsRead(workspaceId, path).then((f) => {
      if (f.mtime !== mtime.current && !f.binary) void load(false);
    }).catch(() => {});
  });

  return (
    <div className="editor">
      {state.error && <div className="diff-empty error-text">{state.error}</div>}
      {state.binary && <div className="diff-empty muted">Binary file — can't be shown here.</div>}
      {state.truncated && <div className="editor-banner">File is larger than 4 MB — showing a read-only preview.</div>}
      <div ref={host} className="editor-host" style={{ display: state.error || state.binary ? "none" : undefined }} />
      {state.loading && <div className="editor-loading"><span className="spinner" /></div>}
      {dirty && <button className="btn sm primary editor-save" onClick={() => void save()}>Save · Ctrl+S</button>}
    </div>
  );
}
