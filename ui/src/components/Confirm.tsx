import { TriangleAlert } from "lucide-react";
import { useUi } from "@/stores/ui";
import { Dialog } from "./Dialog";

export function ConfirmHost() {
  const c = useUi((s) => s.confirmState);
  const resolve = useUi((s) => s.resolveConfirm);
  if (!c) return null;
  return (
    <Dialog title={<span className="row">{c.danger && <TriangleAlert size={17} color="var(--err)" />}{c.title}</span>} onClose={() => resolve(false)}
      footer={<>
        <button className="btn" onClick={() => resolve(false)}>Cancel</button>
        <button className={`btn ${c.danger ? "danger" : "primary"}`} data-autofocus onClick={() => resolve(true)}>{c.confirmLabel ?? "Confirm"}</button>
      </>}>
      {c.message && <div className="dim" style={{ lineHeight: 1.5, whiteSpace: "pre-wrap" }}>{c.message}</div>}
    </Dialog>
  );
}
