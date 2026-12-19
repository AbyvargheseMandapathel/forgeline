import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import { useEffect } from "react";

/** Subscribe to a backend event for the lifetime of the component. */
export function useTauriEvent<P>(name: string, handler: (payload: P) => void) {
  useEffect(() => {
    let un: UnlistenFn | undefined;
    let dead = false;
    listen<P>(name, (e) => handler(e.payload)).then((u) => {
      if (dead) u();
      else un = u;
    });
    return () => {
      dead = true;
      un?.();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [name]);
}

export function onTauri<P>(name: string, handler: (payload: P) => void): Promise<UnlistenFn> {
  return listen<P>(name, (e) => handler(e.payload));
}
