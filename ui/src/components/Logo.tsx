import { useId } from "react";

/** The Forgeline mark (solid in-app variant; the dark-tile variant is icon.svg): a forged "F" whose arms fork like parallel worktrees. */
export function Logo({ size = 22, className }: { size?: number; className?: string }) {
  const id = useId().replace(/:/g, "");
  return (
    <svg className={className} width={size} height={size} viewBox="64 64 896 896" aria-label="Forgeline" role="img">
      <defs>
        <linearGradient id={`t${id}`} x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#ffc247" /><stop offset=".55" stopColor="#ff7a2f" /><stop offset="1" stopColor="#e8431f" /></linearGradient>
              </defs>
      <rect x="64" y="64" width="896" height="896" rx="220" fill={`url(#t${id})`} />
            <g stroke="#1a0e05" strokeWidth="92" strokeLinecap="round" strokeLinejoin="round" fill="none">
        <path d="M330 262 V772" /><path d="M330 262 H700" /><path d="M330 512 H600" />
      </g>
      <g fill="#1a0e05"><circle cx="742" cy="262" r="46" /><circle cx="642" cy="512" r="46" /></g>
      <circle cx="330" cy="772" r="46" fill="#fff4e0" />
    </svg>
  );
}
