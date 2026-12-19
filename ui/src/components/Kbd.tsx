import { displayChord } from "@/lib/hotkeys";

export function Kbd({ chord }: { chord: string }) {
  return (
    <span className="kbd">
      {displayChord(chord).map((k, i) => <span key={i}>{k}</span>)}
    </span>
  );
}
