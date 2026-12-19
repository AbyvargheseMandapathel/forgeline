import { Check, CircleAlert } from "lucide-react";
import type { AgentStatus } from "@/types";

const LABEL: Record<AgentStatus, string> = { idle: "Idle", working: "Working", attention: "Needs your input", review: "Ready for review", exited: "Exited" };

/** Compact indicator: spinner (working), alert (needs you), check (ready), nothing when idle. */
export function StatusDot({ status, size = 14 }: { status: AgentStatus; size?: number }) {
  if (status === "idle" || status === "exited") return null;
  return (
    <span className={`sdot ${status}`} title={LABEL[status]} style={{ width: size, height: size }}>
      {status === "working" && <span className="spinner" style={{ width: size - 2, height: size - 2, borderWidth: 2 }} />}
      {status === "attention" && <CircleAlert size={size} />}
      {status === "review" && <Check size={size - 2} strokeWidth={3} />}
    </span>
  );
}

export const statusLabel = (s: AgentStatus) => LABEL[s];
