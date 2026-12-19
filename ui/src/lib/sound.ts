// Tiny WebAudio chimes so we ship no audio assets.
let ctx: AudioContext | null = null;

function tone(freq: number, start: number, dur: number, gain = 0.07) {
  if (!ctx) return;
  const o = ctx.createOscillator();
  const g = ctx.createGain();
  o.type = "sine";
  o.frequency.value = freq;
  g.gain.setValueAtTime(0, ctx.currentTime + start);
  g.gain.linearRampToValueAtTime(gain, ctx.currentTime + start + 0.015);
  g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + start + dur);
  o.connect(g).connect(ctx.destination);
  o.start(ctx.currentTime + start);
  o.stop(ctx.currentTime + start + dur + 0.05);
}

export const SOUNDS = ["chime", "ping", "pulse", "bell"] as const;

export function playSound(name: string, kind: "done" | "attention" = "done") {
  try {
    ctx ??= new AudioContext();
    if (ctx.state === "suspended") void ctx.resume();
    const up = kind === "done";
    switch (name) {
      case "ping": tone(up ? 1175 : 880, 0, 0.25); break;
      case "pulse": tone(660, 0, 0.12); tone(660, 0.16, 0.12); if (!up) tone(520, 0.32, 0.2); break;
      case "bell": tone(1568, 0, 0.6, 0.05); tone(2093, 0, 0.45, 0.025); break;
      default: tone(up ? 784 : 659, 0, 0.18); tone(up ? 1047 : 784, 0.12, 0.3); break;
    }
  } catch {
    /* audio unavailable */
  }
}
