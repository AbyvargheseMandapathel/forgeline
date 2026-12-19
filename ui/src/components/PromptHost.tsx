import { useState } from "react";
import { useUi } from "@/stores/ui";
import { Dialog } from "./Dialog";

export function PromptHost() {
  const p = useUi((s) => s.promptState);
  const resolve = useUi((s) => s.resolvePrompt);
  if (!p) return null;
  return <PromptInner key={p.title + p.initial} p={p} resolve={resolve} />;
}

function PromptInner({ p, resolve }: { p: NonNullable<ReturnType<typeof useUi.getState>["promptState"]>; resolve: (v: string | null) => void }) {
  const [v, setV] = useState(p.initial ?? "");
  const submit = () => v.trim() && resolve(v.trim());
  return (
    <Dialog title={p.title} onClose={() => resolve(null)}
      footer={<><button className="btn" onClick={() => resolve(null)}>Cancel</button><button className="btn primary" disabled={!v.trim()} onClick={submit}>{p.confirmLabel ?? "OK"}</button></>}>
      <div className="field">
        {p.label && <label>{p.label}</label>}
        {p.multiline ? (
          <textarea className="textarea" data-autofocus value={v} placeholder={p.placeholder} onChange={(e) => setV(e.target.value)} onKeyDown={(e) => e.key === "Enter" && (e.ctrlKey || e.metaKey) && submit()} />
        ) : (
          <input className="input" data-autofocus value={v} placeholder={p.placeholder} onChange={(e) => setV(e.target.value)} onKeyDown={(e) => e.key === "Enter" && submit()} onFocus={(e) => e.target.select()} />
        )}
      </div>
    </Dialog>
  );
}
