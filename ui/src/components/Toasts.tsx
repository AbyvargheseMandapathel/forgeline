import { AlertTriangle, CheckCircle2, Info, X, XCircle } from "lucide-react";
import { useToasts } from "@/stores/toasts";

const ICON = { success: CheckCircle2, error: XCircle, warning: AlertTriangle, info: Info };

export function Toasts() {
  const { toasts, dismiss } = useToasts();
  return (
    <div className="toasts" aria-live="polite">
      {toasts.map((t) => {
        const I = ICON[t.kind];
        return (
          <div key={t.id} className={`toast ${t.kind}`} role="status">
            <I size={16} className="t-ico" />
            <div className="grow">
              <div className="t-title">{t.title}</div>
              {t.message && <div className="t-msg">{t.message}</div>}
              {t.action && <button className="btn sm" style={{ marginTop: 8 }} onClick={() => { t.action!.run(); dismiss(t.id); }}>{t.action.label}</button>}
            </div>
            <button className="iconbtn sm" onClick={() => dismiss(t.id)} aria-label="Dismiss"><X size={13} /></button>
          </div>
        );
      })}
    </div>
  );
}
