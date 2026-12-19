import { useRef } from "react";
import clsx from "clsx";
import type { Node } from "@/lib/layout";
import { PaneFrame } from "./PaneFrame";

interface Props {
  workspaceId: string;
  tabId: string;
  node: Node;
  activePaneId: string | null;
  onResize: (splitId: string, sizes: number[]) => void;
}

export function PaneTree({ workspaceId, tabId, node, activePaneId, onResize }: Props) {
  if (node.type === "leaf") {
    return <PaneFrame workspaceId={workspaceId} pane={node.pane} active={node.pane.id === activePaneId} />;
  }
  return <Split workspaceId={workspaceId} tabId={tabId} node={node} activePaneId={activePaneId} onResize={onResize} />;
}

function Split({ workspaceId, tabId, node, activePaneId, onResize }: Props & { node: Extract<Node, { type: "split" }> }) {
  const ref = useRef<HTMLDivElement>(null);
  const row = node.dir === "row";

  const startDrag = (i: number) => (e: React.PointerEvent) => {
    e.preventDefault();
    const box = ref.current!.getBoundingClientRect();
    const total = row ? box.width : box.height;
    const start = row ? e.clientX : e.clientY;
    const base = [...node.sizes];
    const min = Math.min(0.5 / node.children.length, 80 / total);
    const target = e.currentTarget as HTMLElement;
    target.setPointerCapture(e.pointerId);
    document.body.style.cursor = row ? "col-resize" : "row-resize";
    // Overlay so iframes/terminals don't swallow pointer events while dragging.
    ref.current!.classList.add("dragging");
    const move = (ev: PointerEvent) => {
      const d = ((row ? ev.clientX : ev.clientY) - start) / total;
      const pair = base[i] + base[i + 1];
      const a = Math.min(Math.max(base[i] + d, min), pair - min);
      const next = [...base];
      next[i] = a;
      next[i + 1] = pair - a;
      onResize(node.id, next);
    };
    const up = () => {
      target.removeEventListener("pointermove", move);
      target.removeEventListener("pointerup", up);
      document.body.style.cursor = "";
      ref.current?.classList.remove("dragging");
    };
    target.addEventListener("pointermove", move);
    target.addEventListener("pointerup", up);
  };

  return (
    <div ref={ref} className={clsx("pane-split", row ? "dir-row" : "dir-col")}>
      {node.children.map((c, i) => (
        <div key={c.type === "leaf" ? c.pane.id : c.id} className="pane-split-cell" style={{ flex: `${node.sizes[i] ?? 1 / node.children.length} 1 0` }}>
          <PaneTree workspaceId={workspaceId} tabId={tabId} node={c} activePaneId={activePaneId} onResize={onResize} />
          {i < node.children.length - 1 && <div className={clsx("gutter", row ? "v" : "h")} onPointerDown={startDrag(i)} />}
        </div>
      ))}
    </div>
  );
}
