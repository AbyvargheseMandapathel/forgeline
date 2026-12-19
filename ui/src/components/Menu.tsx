import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { create } from "zustand";
import clsx from "clsx";

export type MenuEntry =
  | { type?: "item"; label: string; icon?: ReactNode; onClick: () => void; danger?: boolean; shortcut?: string; disabled?: boolean; checked?: boolean }
  | { type: "sep" }
  | { type: "label"; label: string };

interface MenuState {
  open: { x: number; y: number; items: MenuEntry[]; anchor?: DOMRect } | null;
  show: (x: number, y: number, items: MenuEntry[], anchor?: DOMRect) => void;
  hide: () => void;
}

export const useMenu = create<MenuState>((set) => ({
  open: null,
  show: (x, y, items, anchor) => set({ open: { x, y, items, anchor } }),
  hide: () => set({ open: null }),
}));

export function openContextMenu(e: { clientX: number; clientY: number; preventDefault: () => void; stopPropagation?: () => void }, items: MenuEntry[]) {
  e.preventDefault();
  e.stopPropagation?.();
  useMenu.getState().show(e.clientX, e.clientY, items);
}

/** Open a menu anchored under a button. */
export function openDropdown(el: HTMLElement, items: MenuEntry[]) {
  const r = el.getBoundingClientRect();
  useMenu.getState().show(r.left, r.bottom + 4, items, r);
}

export function MenuHost() {
  const { open, hide } = useMenu();
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);
  const [focus, setFocus] = useState(-1);

  useLayoutEffect(() => {
    if (!open || !ref.current) return setPos(null);
    const r = ref.current.getBoundingClientRect();
    let left = open.x, top = open.y;
    if (left + r.width > window.innerWidth - 8) left = Math.max(8, window.innerWidth - r.width - 8);
    if (top + r.height > window.innerHeight - 8) top = open.anchor ? Math.max(8, open.anchor.top - r.height - 4) : Math.max(8, window.innerHeight - r.height - 8);
    setPos({ left, top });
    setFocus(-1);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const items = open.items.map((it, i) => ({ it, i })).filter((x) => (x.it.type ?? "item") === "item" && !(x.it as { disabled?: boolean }).disabled);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") { e.preventDefault(); hide(); }
      else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        const idx = items.findIndex((x) => x.i === focus);
        const n = items[(idx + (e.key === "ArrowDown" ? 1 : -1) + items.length) % items.length];
        n && setFocus(n.i);
      } else if (e.key === "Enter" && focus >= 0) {
        e.preventDefault();
        const it = open.items[focus];
        if (it && (it.type ?? "item") === "item") { hide(); (it as { onClick: () => void }).onClick(); }
      }
    };
    const onDown = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) hide(); };
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("mousedown", onDown, true);
    window.addEventListener("blur", hide);
    window.addEventListener("wheel", hide, { passive: true });
    return () => {
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("mousedown", onDown, true);
      window.removeEventListener("blur", hide);
      window.removeEventListener("wheel", hide);
    };
  }, [open, hide, focus]);

  if (!open) return null;
  return (
    <div ref={ref} className="menu" style={{ left: pos?.left ?? open.x, top: pos?.top ?? open.y, visibility: pos ? "visible" : "hidden" }} onContextMenu={(e) => e.preventDefault()}>
      {open.items.map((it, i) => {
        if (it.type === "sep") return <div key={i} className="menu-sep" />;
        if (it.type === "label") return <div key={i} className="menu-label">{it.label}</div>;
        return (
          <button key={i} className={clsx("menu-item", it.danger && "danger", focus === i && "focus")} disabled={it.disabled} onMouseEnter={() => setFocus(i)}
            onClick={() => { hide(); it.onClick(); }}>
            {it.icon}
            <span className="truncate">{it.label}</span>
            {it.checked && <span className="sc">✓</span>}
            {it.shortcut && <span className="sc">{it.shortcut}</span>}
          </button>
        );
      })}
    </div>
  );
}
